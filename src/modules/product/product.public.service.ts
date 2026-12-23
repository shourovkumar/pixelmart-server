import { ObjectId, type Filter } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { ProductDocument } from './product.types.js';

import type {
  ListPublicProductsInput,
  PublicProductSort,
} from './product.public.validation.js';

type StoredPublicProduct = ProductDocument & {
  _id: ObjectId;
};

// Escape special regex characters to keep search input safe.
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Only expose fields needed by public marketplace visitors.
// Never expose private storage keys or internal seller IDs.
function serializePublicProduct(product: StoredPublicProduct) {
  return {
    id: product._id.toString(),

    name: product.name,

    category: product.category,

    shortDescription: product.shortDescription,

    thumbnailUrl: product.thumbnailUrl,

    previewImages: product.previewImages,

    regularPrice: product.regularPrice,

    discountPrice: product.discountPrice ?? null,

    tags: product.tags,

    seller: {
      name: product.sellerName,
    },

    totalSales: product.totalSales,

    averageRating: product.averageRating,

    reviewCount: product.reviewCount,

    createdAt: product.createdAt,

    updatedAt: product.updatedAt,
  };
}

// Public marketplace product listing.
// Only approved products can ever be returned.
export async function listPublicProducts(
  input: ListPublicProductsInput,
) {
  const products =
    database.collection<ProductDocument>('products');

  // Public visitors can never override this status filter.
  const filter: Filter<ProductDocument> = {
    status: 'approved',
  };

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
      { shortDescription: { $regex: expression } },
      { description: { $regex: expression } },
      { sellerName: { $regex: expression } },
      { category: { $regex: expression } },
      { tags: { $regex: expression } },
    ];
  }

  const skip = (input.page - 1) * input.limit;

  // Calculate discounted prices before price-based sorting.
  const sortOptions: Record<
    PublicProductSort,
    Record<string, 1 | -1>
  > = {
    newest: {
      createdAt: -1,
      _id: -1,
    },

    popular: {
      totalSales: -1,
      averageRating: -1,
      reviewCount: -1,
      createdAt: -1,
    },

    'price-low': {
      effectivePrice: 1,
      createdAt: -1,
      _id: -1,
    },

    'price-high': {
      effectivePrice: -1,
      createdAt: -1,
      _id: -1,
    },
  };

  const [documents, total] = await Promise.all([
    products
      .aggregate<StoredPublicProduct>([
        {
          $match: filter,
        },

        {
          $addFields: {
            effectivePrice: {
              $ifNull: ['$discountPrice', '$regularPrice'],
            },
          },
        },

        {
          $sort: sortOptions[input.sort],
        },

        {
          $skip: skip,
        },

        {
          $limit: input.limit,
        },

        {
          $project: {
            effectivePrice: 0,
          },
        },
      ])
      .toArray(),

    products.countDocuments(filter),
  ]);

  return {
    products: documents.map(serializePublicProduct),

    pagination: {
      total,
      currentPage: input.page,
      pageSize: input.limit,
      totalPages: Math.ceil(total / input.limit),
    },

    filters: {
      search: input.search ?? null,
      category: input.category ?? null,
      sort: input.sort,
    },
  };
}
