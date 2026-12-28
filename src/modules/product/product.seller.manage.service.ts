import { ObjectId, type UpdateFilter } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { ProductDocument } from './product.types.js';
import type { UpdateSellerProductInput } from './product.seller.manage.validation.js';

export class SellerProductManagementError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'SellerProductManagementError';
  }
}

function getProductId(value: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(value)) {
    throw new SellerProductManagementError(
      400,
      'Invalid product identifier.',
    );
  }

  return new ObjectId(value);
}

function serializeProduct(
  product: ProductDocument & { _id: ObjectId },
) {
  return {
    id: product._id.toHexString(),
    name: product.name,
    category: product.category,
    shortDescription: product.shortDescription,
    description: product.description,
    thumbnailUrl: product.thumbnailUrl,
    previewImages: product.previewImages ?? [],
    regularPrice: product.regularPrice,
    discountPrice: product.discountPrice ?? null,
    tags: product.tags ?? [],
    status: product.status,
    rejectionReason: product.rejectionReason ?? null,
    totalSales: product.totalSales ?? 0,
    averageRating: product.averageRating ?? 0,
    reviewCount: product.reviewCount ?? 0,
    file: {
      originalName: product.file.originalName,
      contentType: product.file.contentType,
      sizeBytes: product.file.sizeBytes,
    },
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/**
 * Sellers can only update their own non-archived products.
 * An approved/rejected product returns to Pending for a fresh review.
 * The private file, sales, reviews and ratings are never overwritten.
 */
export async function updateSellerProduct(
  sellerId: string,
  productId: string,
  input: UpdateSellerProductInput,
) {
  const _id = getProductId(productId);
  const products = database.collection<ProductDocument>('products');

  const existing = await products.findOne({
    _id,
    sellerId,
  });

  if (!existing) {
    throw new SellerProductManagementError(
      404,
      'Your product was not found.',
    );
  }

  if (existing.status === 'archived') {
    throw new SellerProductManagementError(
      409,
      'Archived products cannot be edited.',
    );
  }

  const now = new Date();
  const nextStatus: ProductDocument['status'] = 'pending';

  const update: UpdateFilter<ProductDocument> = {
    $set: {
      name: input.name,
      category: input.category,
      shortDescription: input.shortDescription,
      description: input.description,
      thumbnailUrl: input.thumbnailUrl,
      previewImages: input.previewImages,
      regularPrice: input.regularPrice,
      tags: input.tags,
      status: nextStatus,
      updatedAt: now,
      ...(input.discountPrice !== undefined
        ? { discountPrice: input.discountPrice }
        : {}),
    },
    ...(input.discountPrice === undefined || existing.status !== 'pending'
      ? {
          $unset: {
            ...(input.discountPrice === undefined
              ? { discountPrice: '' as const }
              : {}),
            ...(existing.status !== 'pending'
              ? {
                  rejectionReason: '' as const,
                  reviewedAt: '' as const,
                  reviewedBy: '' as const,
                }
              : {}),
          },
        }
      : {}),
  };

  const result = await products.updateOne(
    {
      _id,
      sellerId,
      status: existing.status,
    },
    update,
  );

  if (result.matchedCount !== 1) {
    throw new SellerProductManagementError(
      409,
      'The product changed during this update. Refresh and try again.',
    );
  }

  const updated = await products.findOne({ _id, sellerId });

  if (!updated) {
    throw new SellerProductManagementError(
      500,
      'The product was updated but could not be retrieved.',
    );
  }

  return serializeProduct(updated as ProductDocument & { _id: ObjectId });
}

/**
 * Seller archive is a soft status change.
 * Product file and historic order snapshots remain untouched.
 */
export async function archiveSellerProduct(
  sellerId: string,
  productId: string,
) {
  const _id = getProductId(productId);
  const products = database.collection<ProductDocument>('products');

  const product = await products.findOne({ _id, sellerId });

  if (!product) {
    throw new SellerProductManagementError(
      404,
      'Your product was not found.',
    );
  }

  if (product.status === 'archived') {
    return {
      archived: true,
      changed: false,
      product: serializeProduct(product as ProductDocument & { _id: ObjectId }),
    };
  }

  const result = await products.updateOne(
    {
      _id,
      sellerId,
      status: product.status,
    },
    {
      $set: {
        status: 'archived',
        updatedAt: new Date(),
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new SellerProductManagementError(
      409,
      'The product changed before archiving. Refresh and try again.',
    );
  }

  const archived = await products.findOne({ _id, sellerId });

  if (!archived) {
    throw new SellerProductManagementError(
      500,
      'The archived product could not be retrieved.',
    );
  }

  return {
    archived: true,
    changed: true,
    product: serializeProduct(archived as ProductDocument & { _id: ObjectId }),
  };
}
