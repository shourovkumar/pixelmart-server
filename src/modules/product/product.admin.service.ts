import { ObjectId, type Filter } from 'mongodb';

import { env } from '../../config/env.js';
import { supabaseAdmin } from '../../config/supabase.js';
import { database } from '../../database/mongodb.js';

import type { ProductDocument } from './product.types.js';

import type {
  ListAdminProductsInput,
  RejectProductInput,
} from './product.admin.validation.js';

type StoredProduct = ProductDocument & {
  _id: ObjectId;
};

const ADMIN_DOWNLOAD_URL_TTL_SECONDS = 300;

export class AdminProductServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AdminProductServiceError';
  }
}

function getObjectId(value: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(value)) {
    throw new AdminProductServiceError(
      400,
      'Invalid product identifier.',
    );
  }

  return new ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeAdminProduct(product: StoredProduct) {
  return {
    id: product._id.toString(),

    name: product.name,
    category: product.category,

    shortDescription: product.shortDescription,
    description: product.description,

    thumbnailUrl: product.thumbnailUrl,
    previewImages: product.previewImages,

    file: {
      originalName: product.file.originalName,
      contentType: product.file.contentType,
      sizeBytes: product.file.sizeBytes,
    },

    fileType: product.fileType,
    fileSize: product.fileSize,

    regularPrice: product.regularPrice,
    discountPrice: product.discountPrice ?? null,

    tags: product.tags,

    seller: {
      id: product.sellerId,
      name: product.sellerName,
    },

    status: product.status,
    rejectionReason: product.rejectionReason ?? null,

    reviewedAt: product.reviewedAt ?? null,
    reviewedBy: product.reviewedBy ?? null,

    totalSales: product.totalSales,
    averageRating: product.averageRating,
    reviewCount: product.reviewCount,

    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

async function getPendingProduct(productId: string) {
  const _id = getObjectId(productId);

  const products = database.collection<ProductDocument>('products');

  const product = await products.findOne({ _id });

  if (!product) {
    throw new AdminProductServiceError(
      404,
      'Product was not found.',
    );
  }

  if (product.status !== 'pending') {
    throw new AdminProductServiceError(
      409,
      'Only pending products can be reviewed.',
    );
  }

  return {
    _id,
    product: product as StoredProduct,
    products,
  };
}

// List and filter products for Admin.
export async function listAdminProducts(
  input: ListAdminProductsInput,
) {
  const products = database.collection<ProductDocument>('products');

  const filter: Filter<ProductDocument> = {};

  if (input.status !== 'all') {
    filter.status = input.status;
  }

  if (input.category) {
    filter.category = input.category;
  }

  if (input.search) {
    const expression = new RegExp(
      escapeRegex(input.search),
      'i',
    );

    filter.$or = [
      { name: { $regex: expression } },
      { sellerName: { $regex: expression } },
      { category: { $regex: expression } },
    ];
  }

  const skip = (input.page - 1) * input.limit;

  const [records, total] = await Promise.all([
    products
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    products.countDocuments(filter),
  ]);

  return {
    products: records.map((product) =>
      serializeAdminProduct(product as StoredProduct),
    ),

    pagination: {
      total,
      currentPage: input.page,
      pageSize: input.limit,
      totalPages: Math.ceil(total / input.limit),
    },

    filters: {
      status: input.status,
      category: input.category ?? null,
      search: input.search ?? null,
    },
  };
}

// Get complete Admin product details and a temporary private download URL.
export async function getAdminProduct(productId: string) {
  const _id = getObjectId(productId);

  const products = database.collection<ProductDocument>('products');

  const product = await products.findOne({ _id });

  if (!product) {
    throw new AdminProductServiceError(
      404,
      'Product was not found.',
    );
  }

  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_PRODUCT_BUCKET)
    .createSignedUrl(
      product.file.storageKey,
      ADMIN_DOWNLOAD_URL_TTL_SECONDS,
      {
        download: product.file.originalName,
      },
    );

  if (error || !data?.signedUrl) {
    throw new AdminProductServiceError(
      502,
      'Unable to generate the private product download link.',
    );
  }

  return {
    product: serializeAdminProduct(product as StoredProduct),

    fileAccess: {
      downloadUrl: data.signedUrl,
      expiresInSeconds: ADMIN_DOWNLOAD_URL_TTL_SECONDS,
    },
  };
}

// Approve a product submitted by a Seller.
export async function approveAdminProduct(
  adminId: string,
  productId: string,
) {
  const {
    _id,
    product,
    products,
  } = await getPendingProduct(productId);

  if (product.sellerId === adminId) {
    throw new AdminProductServiceError(
      403,
      'You cannot approve your own product.',
    );
  }

  const now = new Date();

  // Conditional update prevents two Admins from reviewing
  // the same pending product simultaneously.
  const result = await products.updateOne(
    {
      _id,
      status: 'pending',
    },
    {
      $set: {
        status: 'approved',
        reviewedAt: now,
        reviewedBy: adminId,
        updatedAt: now,
      },
      $unset: {
        rejectionReason: '',
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminProductServiceError(
      409,
      'This product was already reviewed. Refresh the product list.',
    );
  }

  const updatedProduct = await products.findOne({ _id });

  if (!updatedProduct) {
    throw new Error('Approved product could not be retrieved.');
  }

  return serializeAdminProduct(updatedProduct as StoredProduct);
}

// Reject a product submitted by a Seller.
export async function rejectAdminProduct(
  adminId: string,
  productId: string,
  input: RejectProductInput,
) {
  const {
    _id,
    product,
    products,
  } = await getPendingProduct(productId);

  if (product.sellerId === adminId) {
    throw new AdminProductServiceError(
      403,
      'You cannot reject your own product.',
    );
  }

  const now = new Date();

  // Rejected products remain unavailable in the marketplace.
  const result = await products.updateOne(
    {
      _id,
      status: 'pending',
    },
    {
      $set: {
        status: 'rejected',
        rejectionReason: input.reason,
        reviewedAt: now,
        reviewedBy: adminId,
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminProductServiceError(
      409,
      'This product was already reviewed. Refresh the product list.',
    );
  }

  const updatedProduct = await products.findOne({ _id });

  if (!updatedProduct) {
    throw new Error('Rejected product could not be retrieved.');
  }

  return serializeAdminProduct(updatedProduct as StoredProduct);
}

// Archive an approved or rejected product.
export async function archiveAdminProduct(
  productId: string,
) {
  const _id = getObjectId(productId);

  const products = database.collection<ProductDocument>('products');

  const product = await products.findOne({ _id });

  if (!product) {
    throw new AdminProductServiceError(
      404,
      'Product was not found.',
    );
  }

  if (product.status === 'archived') {
    throw new AdminProductServiceError(
      409,
      'This product is already archived.',
    );
  }

  // Pending products must complete the review process first.
  if (
    product.status !== 'approved' &&
    product.status !== 'rejected'
  ) {
    throw new AdminProductServiceError(
      409,
      'Only approved or rejected products can be archived.',
    );
  }

  const currentStatus = product.status;
  const now = new Date();

  // Conditional update prevents a simultaneous status change
  // from being overwritten by this archive operation.
  const result = await products.updateOne(
    {
      _id,
      status: currentStatus,
    },
    {
      $set: {
        status: 'archived',
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminProductServiceError(
      409,
      'The product status changed before archiving. Refresh and try again.',
    );
  }

  const archivedProduct = await products.findOne({ _id });

  if (!archivedProduct) {
    throw new Error('Archived product could not be retrieved.');
  }

  // Product metadata and Supabase storage file are preserved.
  return serializeAdminProduct(archivedProduct as StoredProduct);
}
