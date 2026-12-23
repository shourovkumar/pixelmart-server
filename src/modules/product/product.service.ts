import {
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

import { env } from '../../config/env.js';
import { supabaseAdmin } from '../../config/supabase.js';
import { database } from '../../database/mongodb.js';

import {
  ALLOWED_PRODUCT_FILE_EXTENSIONS,
} from './product.constants.js';

import type { ProductDocument } from './product.types.js';

import type {
  CreateProductInput,
  UploadIntentInput,
} from './product.validation.js';

const UPLOAD_INTENT_TTL_SECONDS = 7200;

export class ProductServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ProductServiceError';
  }
}

function generateUploadProof(
  sellerId: string,
  storageKey: string,
  input: UploadIntentInput,
  expiresAt: number,
): string {
  const payload = JSON.stringify({
    sellerId,
    storageKey,
    fileName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    expiresAt,
  });

  const signature = createHmac('sha256', env.BETTER_AUTH_SECRET)
    .update(payload)
    .digest('hex');

  return `${expiresAt}.${signature}`;
}

function verifyUploadProof(
  sellerId: string,
  input: CreateProductInput['file'],
): void {
  const [expiryText, suppliedSignature] = input.uploadProof.split('.');

  const expiresAt = Number(expiryText);

  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now() ||
    !suppliedSignature
  ) {
    throw new ProductServiceError(
      400,
      'Upload permission has expired. Please upload the file again.',
    );
  }

  const expectedPayload = JSON.stringify({
    sellerId,
    storageKey: input.storageKey,
    fileName: input.originalName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    expiresAt,
  });

  const expectedSignature = createHmac(
    'sha256',
    env.BETTER_AUTH_SECRET,
  )
    .update(expectedPayload)
    .digest();

  const actualSignature = Buffer.from(suppliedSignature, 'hex');

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new ProductServiceError(
      400,
      'Invalid upload verification proof.',
    );
  }
}

// Creates a permission for a Seller to upload one product file.
export async function createProductUploadIntent(
  sellerId: string,
  input: UploadIntentInput,
) {
  const extension = input.fileName.split('.').pop()?.toLowerCase();

  if (
    !extension ||
    !(ALLOWED_PRODUCT_FILE_EXTENSIONS as readonly string[]).includes(extension)
  ) {
    throw new ProductServiceError(400, 'Unsupported product file format.');
  }

  const storageKey = `products/${sellerId}/${randomUUID()}.${extension}`;

  const expiresAt = Date.now() + UPLOAD_INTENT_TTL_SECONDS * 1000;

  const uploadProof = generateUploadProof(
    sellerId,
    storageKey,
    input,
    expiresAt,
  );

  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_PRODUCT_BUCKET)
    .createSignedUploadUrl(storageKey, {
      upsert: false,
    });

  if (error) {
    throw new Error(
      `Unable to create upload permission: ${error.message}`,
    );
  }

  return {
    bucket: env.SUPABASE_PRODUCT_BUCKET,
    storageKey: data.path,
    token: data.token,
    signedUrl: data.signedUrl,
    expiresInSeconds: UPLOAD_INTENT_TTL_SECONDS,
    originalName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    uploadProof,
  };
}

// Verifies the uploaded file and creates a Pending product.
export async function createProduct(
  sellerId: string,
  sellerName: string,
  input: CreateProductInput,
) {
  verifyUploadProof(sellerId, input.file);

  const pathMatch =
    /^products\/([^/]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-z0-9]+)$/i.exec(
      input.file.storageKey,
    );

  if (!pathMatch) {
    throw new ProductServiceError(
      403,
      'Invalid product storage path.',
    );
  }

  // Explicitly validate all captured path segments.
  const [, pathSellerId, pathUuid, pathExtension] = pathMatch;

  if (
    !pathSellerId ||
    !pathUuid ||
    !pathExtension ||
    pathSellerId !== sellerId
  ) {
    throw new ProductServiceError(
      403,
      'You can only attach files uploaded to your own storage path.',
    );
  }

  const extension = input.file.originalName
    .split('.')
    .pop()
    ?.toLowerCase();

  if (
    !extension ||
    !(ALLOWED_PRODUCT_FILE_EXTENSIONS as readonly string[]).includes(extension) ||
    pathExtension.toLowerCase() !== extension
  ) {
    throw new ProductServiceError(400, 'Invalid product file extension.');
  }

  // Inspect the real uploaded object, not just the submitted metadata.
  const { data: uploadedFile, error: storageError } =
    await supabaseAdmin.storage
      .from(env.SUPABASE_PRODUCT_BUCKET)
      .info(input.file.storageKey);

  if (storageError || !uploadedFile) {
    throw new ProductServiceError(
      400,
      'Uploaded file was not found. Please upload your product file first.',
    );
  }

  if (
    typeof uploadedFile.size !== 'number' ||
    uploadedFile.size !== input.file.sizeBytes
  ) {
    throw new ProductServiceError(
      400,
      'Uploaded file size does not match the upload request.',
    );
  }

  if (
    !uploadedFile.contentType ||
    uploadedFile.contentType.toLowerCase() !==
      input.file.contentType.toLowerCase()
  ) {
    throw new ProductServiceError(
      400,
      'Uploaded file content type does not match the upload request.',
    );
  }

  const products = database.collection<ProductDocument>('products');

  // Prevent reusing one uploaded file for multiple products.
  await products.createIndex(
    { 'file.storageKey': 1 },
    {
      unique: true,
      name: 'unique_product_storage_key',
    },
  );

  const existingProduct = await products.findOne({
    'file.storageKey': input.file.storageKey,
  });

  if (existingProduct) {
    throw new ProductServiceError(
      409,
      'This uploaded file is already associated with a product.',
    );
  }

  const now = new Date();

  const product: ProductDocument = {
    name: input.name,
    category: input.category,
    shortDescription: input.shortDescription,
    description: input.description,
    thumbnailUrl: input.thumbnailUrl,
    previewImages: input.previewImages,

    // Never store the uploadProof in MongoDB.
    file: {
      storageKey: uploadedFile.name,
      originalName: input.file.originalName,
      contentType: uploadedFile.contentType,
      sizeBytes: uploadedFile.size,
    },

    fileType: extension,
    fileSize: uploadedFile.size,

    regularPrice: input.regularPrice,
    discountPrice: input.discountPrice,
    tags: input.tags,

    // These values come from the verified session.
    sellerId,
    sellerName,

    // All newly submitted products require Admin approval.
    status: 'pending',

    totalSales: 0,
    averageRating: 0,
    reviewCount: 0,

    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await products.insertOne(product);

    return {
      id: result.insertedId.toString(),
      ...product,
    };
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ProductServiceError(
        409,
        'This uploaded file is already associated with a product.',
      );
    }

    throw error;
  }
}
