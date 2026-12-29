import type { Document, Filter } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument } from './product.types.js';

import type { ListSellerProductsInput } from './product.seller.validation.js';

const products =
  database.collection<ProductDocument>('products');

const orders =
  database.collection<OrderDocument>('orders');

interface SellerProductSalesRow extends Document {
  _id: string;
  totalSales: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeSellerProduct(
  product: ProductDocument & {
    _id: NonNullable<ProductDocument['_id']>;
  },
) {
  return {
    id: product._id.toString(),

    name: product.name,
    category: product.category,
    shortDescription: product.shortDescription,
    description: product.description,
    thumbnailUrl: product.thumbnailUrl,
    previewImages: product.previewImages ?? [],
    tags: product.tags ?? [],

    totalSales: product.totalSales ?? 0,

    averageRating: product.averageRating ?? 0,
    reviewCount: product.reviewCount ?? 0,

    file: {
      originalName: product.file.originalName,
      contentType: product.file.contentType,
      sizeBytes: product.file.sizeBytes,
    },

    regularPrice: product.regularPrice,
    discountPrice: product.discountPrice ?? null,

    status: product.status,
    rejectionReason: product.rejectionReason ?? null,

    reviewedAt: product.reviewedAt?.toISOString() ?? null,

    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

/**
 * Calculates product sales from verified paid Order records.
 *
 * Product status does not affect historical sales.
 * Archived products retain their original sales history.
 *
 * The count is derived from Orders instead of relying on
 * the denormalized Product.totalSales field.
 */
async function getSellerProductSales(
  sellerId: string,
  productIds: string[],
): Promise<Map<string, number>> {
  if (productIds.length === 0) {
    return new Map();
  }

  const salesRows = await orders
    .aggregate<SellerProductSalesRow>([
      {
        $match: {
          paymentStatus: 'paid',
          'items.seller.sellerId': sellerId,
          'items.productId': {
            $in: productIds,
          },
        },
      },
      {
        $unwind: '$items',
      },
      {
        $match: {
          'items.seller.sellerId': sellerId,
          'items.productId': {
            $in: productIds,
          },
        },
      },
      {
        $group: {
          _id: '$items.productId',
          totalSales: {
            $sum: {
              $ifNull: ['$items.quantity', 1],
            },
          },
        },
      },
    ])
    .toArray();

  return new Map(
    salesRows.map((row) => [
      row._id,
      row.totalSales,
    ]),
  );
}

/**
 * Returns only the products owned by the authenticated Seller.
 * The sellerId must come from the verified Better Auth session.
 */
export async function listSellerProducts(
  sellerId: string,
  input: ListSellerProductsInput,
) {
  const filter: Filter<ProductDocument> = {
    sellerId,
  };

  if (input.status !== 'all') {
    filter.status = input.status;
  }

  if (input.category) {
    filter.category =
      input.category as ProductDocument['category'];
  }

  if (input.search) {
    const searchRegex = new RegExp(
      escapeRegex(input.search),
      'i',
    );

    filter.$or = [
      { name: searchRegex },
      { shortDescription: searchRegex },
      { 'file.originalName': searchRegex },
    ];
  }

  const skip = (input.page - 1) * input.limit;

  const [total, documents] = await Promise.all([
    products.countDocuments(filter),

    products
      .find(filter)
      .sort({
        createdAt: -1,
        _id: -1,
      })
      .skip(skip)
      .limit(input.limit)
      .toArray(),
  ]);

  const productIds = documents
    .map((product) => product._id?.toString())
    .filter(
      (productId): productId is string =>
        Boolean(productId),
    );

  const salesByProductId = await getSellerProductSales(
    sellerId,
    productIds,
  );

  return {
    products: documents.map((product) => {
      const productId = product._id?.toString() ?? '';

      const productWithActualSales = {
        ...product,
        totalSales:
          salesByProductId.get(productId) ?? 0,
      } as ProductDocument & {
        _id: NonNullable<ProductDocument['_id']>;
      };

      return serializeSellerProduct(
        productWithActualSales,
      );
    }),

    pagination: {
      total,
      currentPage: input.page,
      pageSize: input.limit,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}
