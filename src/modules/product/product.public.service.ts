import { ObjectId, type Document, type Filter } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument } from './product.types.js';

import { ALLOWED_PRODUCT_FILE_EXTENSIONS } from './product.constants.js';

import type {
  ListPublicProductsInput,
  PublicProductSort,
} from './product.public.validation.js';

type StoredPublicProduct = ProductDocument & {
  _id: ObjectId;
};

interface ProductPaidSalesRow extends Document {
  _id: string;
  totalSales: number;
}

export class PublicProductServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PublicProductServiceError';
  }
}

const products =
  database.collection<ProductDocument>('products');

const orders =
  database.collection<OrderDocument>('orders');

// Escape special regex characters to keep search input safe.
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Calculates sales from successfully paid Orders.
 * Refunded Orders are excluded because their paymentStatus
 * is no longer paid.
 *
 * Sales are calculated from immutable Order item snapshots,
 * not the denormalized Product.totalSales field.
 */
async function getPaidSalesByProductIds(
  productIds: string[],
): Promise<Map<string, number>> {
  const uniqueProductIds = Array.from(new Set(productIds));

  if (uniqueProductIds.length === 0) {
    return new Map();
  }

  const salesRows = await orders
    .aggregate<ProductPaidSalesRow>([
      {
        $match: {
          paymentStatus: 'paid',
          'items.productId': {
            $in: uniqueProductIds,
          },
        },
      },
      {
        $unwind: '$items',
      },
      {
        $match: {
          'items.productId': {
            $in: uniqueProductIds,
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

// Only expose fields needed by public marketplace visitors.
// Never expose private storage keys or internal seller IDs.
function serializePublicProduct(
  product: StoredPublicProduct,
  totalSales: number,
) {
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

    totalSales,

    averageRating: product.averageRating,

    reviewCount: product.reviewCount,

    createdAt: product.createdAt,

    updatedAt: product.updatedAt,
  };
}

// Serialize complete public details without exposing private file information.
function serializePublicProductDetails(
  product: StoredPublicProduct,
  totalSales: number,
) {
  return {
    id: product._id.toString(),

    name: product.name,

    category: product.category,

    shortDescription: product.shortDescription,

    description: product.description,

    thumbnailUrl: product.thumbnailUrl,

    previewImages: product.previewImages,

    fileType: product.fileType,

    fileSize: product.fileSize,

    regularPrice: product.regularPrice,

    discountPrice: product.discountPrice ?? null,

    tags: product.tags,

    seller: {
      name: product.sellerName,
    },

    totalSales,

    averageRating: product.averageRating,

    reviewCount: product.reviewCount,

    createdAt: product.createdAt,

    updatedAt: product.updatedAt,
  };
}

// Public marketplace product listing.
// Every filter is applied server-side and only approved products are returned.
export async function listPublicProducts(
  input: ListPublicProductsInput,
) {
  const filter: Filter<ProductDocument> = {
    status: 'approved',
  };

  if (input.category) {
    filter.category = input.category;
  }

  if (input.sellerId) {
    filter.sellerId = input.sellerId;
  }

  if (input.fileType) {
    filter.fileType = input.fileType;
  }

  if (input.minRating !== undefined) {
    filter.averageRating = {
      $gte: input.minRating,
    };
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

  if (!Number.isSafeInteger(skip)) {
    throw new PublicProductServiceError(
      400,
      'Requested product page is too large.',
    );
  }

  const sortOptions: Record<
    Exclude<PublicProductSort, 'popular'>,
    Record<string, 1 | -1>
  > = {
    newest: {
      createdAt: -1,
      _id: -1,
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

  const listingPipeline: Document[] = [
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
  ];

  if (
    input.minPrice !== undefined ||
    input.maxPrice !== undefined
  ) {
    const priceCondition: Record<string, number> = {};

    if (input.minPrice !== undefined) {
      priceCondition.$gte = input.minPrice;
    }

    if (input.maxPrice !== undefined) {
      priceCondition.$lte = input.maxPrice;
    }

    listingPipeline.push({
      $match: {
        effectivePrice: priceCondition,
      },
    });
  }

  let documentsPromise: Promise<StoredPublicProduct[]>;

  if (input.sort === 'popular') {
    // IMPORTANT:
    // Paid sales are calculated BEFORE sorting and pagination.
    // This ensures Popular sorting ranks the entire filtered
    // marketplace, not just products on the current page.
    const popularPipeline: Document[] = [
      ...listingPipeline,
      {
        $addFields: {
          listingProductId: {
            $toString: '$_id',
          },
        },
      },
      {
        $lookup: {
          from: 'orders',
          localField: 'listingProductId',
          foreignField: 'items.productId',
          let: {
            listingProductId: '$listingProductId',
          },
          pipeline: [
            {
              $match: {
                paymentStatus: 'paid',
              },
            },
            {
              $unwind: '$items',
            },
            {
              $match: {
                $expr: {
                  $eq: [
                    '$items.productId',
                    '$$listingProductId',
                  ],
                },
              },
            },
            {
              $group: {
                _id: null,
                totalSales: {
                  $sum: {
                    $ifNull: ['$items.quantity', 1],
                  },
                },
              },
            },
          ],
          as: 'paidSales',
        },
      },
      {
        $addFields: {
          totalSales: {
            $ifNull: [
              {
                $arrayElemAt: [
                  '$paidSales.totalSales',
                  0,
                ],
              },
              0,
            ],
          },
        },
      },
      {
        $sort: {
          totalSales: -1,
          averageRating: -1,
          reviewCount: -1,
          createdAt: -1,
          _id: -1,
        },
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
          listingProductId: 0,
          paidSales: 0,
        },
      },
    ];

    documentsPromise = products
      .aggregate<StoredPublicProduct>(popularPipeline)
      .toArray();
  } else {
    documentsPromise = products
      .aggregate<StoredPublicProduct>([
        ...listingPipeline,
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
      .toArray();
  }

  const [documents, countRows, storedFileTypes] =
    await Promise.all([
      documentsPromise,

      products
        .aggregate<{ total: number }>([
          ...listingPipeline,
          {
            $count: 'total',
          },
        ])
        .toArray(),

      products.distinct('fileType', {
        status: 'approved',
      }),
    ]);

  const total = countRows[0]?.total ?? 0;

  // Popular results already contain paid Order counts.
  // Other sorting modes calculate counts only for the products
  // returned on the current page, avoiding an expensive lookup
  // against every marketplace product.
  const salesByProductId =
    input.sort === 'popular'
      ? new Map(
          documents.map((product) => [
            product._id.toString(),
            product.totalSales ?? 0,
          ]),
        )
      : await getPaidSalesByProductIds(
          documents.map((product) => product._id.toString()),
        );

  const allowedExtensions =
    ALLOWED_PRODUCT_FILE_EXTENSIONS as readonly string[];

  const availableFileTypes = Array.from(
    new Set(
      storedFileTypes
        .filter(
          (value): value is string =>
            typeof value === 'string',
        )
        .map((value) => value.toLowerCase())
        .filter((value) =>
          allowedExtensions.includes(value),
        ),
    ),
  ).sort();

  return {
    products: documents.map((product) =>
      serializePublicProduct(
        product,
        salesByProductId.get(product._id.toString()) ?? 0,
      ),
    ),

    pagination: {
      total,
      currentPage: input.page,
      pageSize: input.limit,
      totalPages: Math.ceil(total / input.limit),
    },

    filters: {
      search: input.search ?? null,
      sellerId: input.sellerId ?? null,
      category: input.category ?? null,
      fileType: input.fileType ?? null,
      minPrice: input.minPrice ?? null,
      maxPrice: input.maxPrice ?? null,
      minRating: input.minRating ?? null,
      sort: input.sort,
      availableFileTypes,
    },
  };
}

// Retrieve complete details of one publicly approved product.
export async function getPublicProduct(productId: string) {
  if (!/^[a-f\d]{24}$/i.test(productId)) {
    throw new PublicProductServiceError(
      400,
      'Invalid product identifier.',
    );
  }

  // Status is enforced by the server.
  // Pending, rejected and archived products are never public.
  const product = await products.findOne({
    _id: new ObjectId(productId),
    status: 'approved',
  });

  if (!product) {
    throw new PublicProductServiceError(
      404,
      'Product was not found.',
    );
  }

  const salesByProductId = await getPaidSalesByProductIds([
    product._id!.toString(),
  ]);

  return serializePublicProductDetails(
    product as StoredPublicProduct,
    salesByProductId.get(product._id!.toString()) ?? 0,
  );
}
