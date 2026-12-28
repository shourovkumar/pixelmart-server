import { randomUUID } from 'node:crypto';
import { ObjectId, type Document } from 'mongodb';

import { database } from '../../database/mongodb.js';
import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument, ProductReview } from '../product/product.types.js';

import type {
  CreateProductReviewInput,
  ListManagedReviewsInput,
  ListProductReviewsInput,
  ModerateProductReviewInput,
} from './review.validation.js';

const products = database.collection<ProductDocument>('products');
const orders = database.collection<OrderDocument>('orders');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export class ReviewServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ReviewServiceError';
  }
}

function toObjectId(value: string, label: string): ObjectId {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new ReviewServiceError(400, `Invalid ${label}.`);
  }

  return new ObjectId(value);
}

function pagination(page: number, limit: number) {
  const skip = (page - 1) * limit;

  if (!Number.isSafeInteger(skip)) {
    throw new ReviewServiceError(400, 'Requested review page is too large.');
  }

  return { skip, page, limit };
}

// Rating summaries are recomputed from published reviews inside the same
// atomic product update that changes the embedded review array.
function refreshRatingStages(): Document[] {
  const publishedReviews = {
    $filter: {
      input: { $ifNull: ['$reviews', []] },
      as: 'review',
      cond: { $eq: ['$$review.status', 'published'] },
    },
  };

  return [
    {
      $set: {
        reviewCount: { $size: publishedReviews },
        averageRating: {
          $ifNull: [
            {
              $avg: {
                $map: {
                  input: publishedReviews,
                  as: 'review',
                  in: '$$review.rating',
                },
              },
            },
            0,
          ],
        },
      },
    },
  ];
}

function publicReview(review: ProductReview) {
  return {
    id: review.id,
    buyerName: review.buyerName,
    rating: review.rating,
    comment: review.comment,
    verifiedPurchase: review.verifiedPurchase,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

interface AggregatedReview {
  id: string;
  productId: string;
  productName: string;
  productStatus: string;
  buyerName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  status: 'published' | 'hidden';
  createdAt: Date;
  updatedAt: Date;
}

async function aggregateReviewPage(
  pipeline: Document[],
): Promise<{ reviews: AggregatedReview[]; pagination: { total: number; currentPage: number; pageSize: number; totalPages: number } }> {
  const rows = await products.aggregate<{
    items: AggregatedReview[];
    metadata: Array<{ total: number }>;
  }>(pipeline).toArray();

  const result = rows[0];
  const total = result?.metadata[0]?.total ?? 0;
  const page = Number((pipeline.find(stage => '$facet' in stage) as Document | undefined)?.$facet?.items?.[0]?.$skip ?? 0);
  const limit = Number((pipeline.find(stage => '$facet' in stage) as Document | undefined)?.$facet?.items?.[1]?.$limit ?? 10);

  return {
    reviews: result?.items ?? [],
    pagination: {
      total,
      currentPage: Math.floor(page / limit) + 1,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// Public visitors can only see reviews on an approved product, and only
// reviews that are currently published.
export async function listPublicProductReviews(
  productId: string,
  input: ListProductReviewsInput,
) {
  const _id = toObjectId(productId, 'product identifier');
  const product = await products.findOne(
    { _id, status: 'approved' },
    { projection: { reviews: 1, averageRating: 1, reviewCount: 1 } },
  );

  if (!product) {
    throw new ReviewServiceError(404, 'Product was not found.');
  }

  const allPublished = (product.reviews ?? [])
    .filter(review => review.status === 'published')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const { skip, page, limit } = pagination(input.page, input.limit);

  return {
    reviews: allPublished.slice(skip, skip + limit).map(publicReview),
    summary: {
      averageRating: product.averageRating ?? 0,
      reviewCount: product.reviewCount ?? allPublished.length,
    },
    pagination: {
      total: allPublished.length,
      currentPage: page,
      pageSize: limit,
      totalPages: Math.ceil(allPublished.length / limit),
    },
  };
}

// A review can be created only by a buyer who owns a paid, completed order
// containing this product. The order snapshot is the purchase source of truth.
export async function createProductReview(
  userId: string,
  buyerName: string,
  productId: string,
  input: CreateProductReviewInput,
) {
  const _id = toObjectId(productId, 'product identifier');
  const normalizedUserId = String(userId);
  const product = await products.findOne({ _id, status: 'approved' });

  if (!product) {
    throw new ReviewServiceError(404, 'Approved product was not found.');
  }

  if (product.sellerId === normalizedUserId) {
    throw new ReviewServiceError(403, 'You cannot review your own product.');
  }

  const qualifyingOrder = await orders.findOne({
    'buyer.userId': normalizedUserId,
    paymentStatus: 'paid',
    orderStatus: 'completed',
    items: {
      $elemMatch: {
        productId: _id.toHexString(),
      },
    },
  }, { projection: { _id: 1 } });

  if (!qualifyingOrder) {
    throw new ReviewServiceError(
      403,
      'A review is available only after purchasing and completing payment for this product.',
    );
  }

  const now = new Date();
  const review: ProductReview = {
    id: randomUUID(),
    userId: normalizedUserId,
    buyerName: buyerName.trim().slice(0, 80) || 'Verified Buyer',
    rating: input.rating,
    comment: input.comment,
    verifiedPurchase: true,
    status: 'published',
    createdAt: now,
    updatedAt: now,
  };

  const result = await products.updateOne(
    {
      _id,
      status: 'approved',
      'reviews.userId': { $ne: normalizedUserId },
    },
    [
      {
        $set: {
          reviews: {
            $concatArrays: [
              { $ifNull: ['$reviews', []] },
              [{ $literal: review }],
            ],
          },
        },
      },
      ...refreshRatingStages(),
    ],
  );

  if (result.matchedCount !== 1) {
    const existing = await products.findOne(
      { _id, 'reviews.userId': normalizedUserId },
      { projection: { _id: 1 } },
    );

    if (existing) {
      throw new ReviewServiceError(409, 'You have already reviewed this product. Edit your existing review instead.');
    }

    throw new ReviewServiceError(409, 'The product changed while the review was being submitted. Please try again.');
  }

  return publicReview(review);
}

export async function updateProductReview(
  userId: string,
  productId: string,
  reviewId: string,
  input: CreateProductReviewInput,
) {
  const _id = toObjectId(productId, 'product identifier');
  const now = new Date();
  const result = await products.updateOne(
    {
      _id,
      reviews: {
        $elemMatch: {
          id: reviewId,
          userId: String(userId),
        },
      },
    },
    [
      {
        $set: {
          reviews: {
            $map: {
              input: { $ifNull: ['$reviews', []] },
              as: 'review',
              in: {
                $cond: [
                  { $eq: ['$$review.id', reviewId] },
                  {
                    $mergeObjects: [
                      '$$review',
                      { $literal: { rating: input.rating, comment: input.comment, updatedAt: now } },
                    ],
                  },
                  '$$review',
                ],
              },
            },
          },
        },
      },
      ...refreshRatingStages(),
    ],
  );

  if (result.matchedCount !== 1) {
    const review = await products.findOne(
      { _id, 'reviews.id': reviewId },
      { projection: { _id: 1, 'reviews.$': 1 } },
    );

    if (review) {
      throw new ReviewServiceError(403, 'You can edit only your own review.');
    }

    throw new ReviewServiceError(404, 'Review was not found.');
  }

  const updated = await products.findOne(
    { _id, 'reviews.id': reviewId },
    { projection: { 'reviews.$': 1 } },
  );
  const savedReview = updated?.reviews?.[0];

  if (!savedReview) {
    throw new ReviewServiceError(404, 'Updated review could not be retrieved.');
  }

  return publicReview(savedReview);
}

export async function deleteProductReview(
  userId: string,
  productId: string,
  reviewId: string,
) {
  const _id = toObjectId(productId, 'product identifier');
  const result = await products.updateOne(
    {
      _id,
      reviews: {
        $elemMatch: {
          id: reviewId,
          userId: String(userId),
        },
      },
    },
    [
      {
        $set: {
          reviews: {
            $filter: {
              input: { $ifNull: ['$reviews', []] },
              as: 'review',
              cond: { $ne: ['$$review.id', reviewId] },
            },
          },
        },
      },
      ...refreshRatingStages(),
    ],
  );

  if (result.matchedCount !== 1) {
    const review = await products.findOne(
      { _id, 'reviews.id': reviewId },
      { projection: { _id: 1 } },
    );

    if (review) {
      throw new ReviewServiceError(403, 'You can delete only your own review.');
    }

    throw new ReviewServiceError(404, 'Review was not found.');
  }

  return { deleted: true };
}

// Buyers can retrieve their own published or hidden reviews from the dashboard.
export async function listMyProductReviews(
  userId: string,
  input: ListProductReviewsInput,
) {
  const { skip, page, limit } = pagination(input.page, input.limit);
  const pipeline: Document[] = [
    { $match: { 'reviews.userId': String(userId) } },
    { $unwind: '$reviews' },
    { $match: { 'reviews.userId': String(userId) } },
    {
      $project: {
        _id: 0,
        id: '$reviews.id',
        productId: { $toString: '$_id' },
        productName: '$name',
        thumbnailUrl: '$thumbnailUrl',
        rating: '$reviews.rating',
        comment: '$reviews.comment',
        verifiedPurchase: '$reviews.verifiedPurchase',
        status: '$reviews.status',
        createdAt: '$reviews.createdAt',
        updatedAt: '$reviews.updatedAt',
      },
    },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        metadata: [{ $count: 'total' }],
      },
    },
  ];

  const rows = await products.aggregate<{
    items: Array<Record<string, unknown>>;
    metadata: Array<{ total: number }>;
  }>(pipeline).toArray();
  const result = rows[0];
  const total = result?.metadata[0]?.total ?? 0;

  return {
    reviews: result?.items ?? [],
    pagination: {
      total,
      currentPage: page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function listSellerProductReviews(
  sellerId: string,
  input: ListManagedReviewsInput,
) {
  const { skip, limit } = pagination(input.page, input.limit);
  const pipeline: Document[] = [
    { $match: { sellerId: String(sellerId), 'reviews.0': { $exists: true } } },
    { $unwind: '$reviews' },
  ];

  if (input.status) pipeline.push({ $match: { 'reviews.status': input.status } });
  if (input.rating) pipeline.push({ $match: { 'reviews.rating': input.rating } });

  pipeline.push(
    {
      $project: {
        _id: 0,
        id: '$reviews.id',
        productId: { $toString: '$_id' },
        productName: '$name',
        productStatus: '$status',
        buyerName: '$reviews.buyerName',
        rating: '$reviews.rating',
        comment: '$reviews.comment',
        verifiedPurchase: '$reviews.verifiedPurchase',
        status: '$reviews.status',
        createdAt: '$reviews.createdAt',
        updatedAt: '$reviews.updatedAt',
      },
    },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        metadata: [{ $count: 'total' }],
      },
    },
  );

  return aggregateReviewPage(pipeline);
}

export async function listAdminProductReviews(input: ListManagedReviewsInput) {
  const { skip, limit } = pagination(input.page, input.limit);
  const pipeline: Document[] = [
    { $match: { 'reviews.0': { $exists: true } } },
    { $unwind: '$reviews' },
  ];

  if (input.status) pipeline.push({ $match: { 'reviews.status': input.status } });
  if (input.rating) pipeline.push({ $match: { 'reviews.rating': input.rating } });

  pipeline.push(
    {
      $project: {
        _id: 0,
        id: '$reviews.id',
        productId: { $toString: '$_id' },
        productName: '$name',
        productStatus: '$status',
        sellerId: '$sellerId',
        buyerName: '$reviews.buyerName',
        rating: '$reviews.rating',
        comment: '$reviews.comment',
        verifiedPurchase: '$reviews.verifiedPurchase',
        status: '$reviews.status',
        createdAt: '$reviews.createdAt',
        updatedAt: '$reviews.updatedAt',
      },
    },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        metadata: [{ $count: 'total' }],
      },
    },
  );

  return aggregateReviewPage(pipeline);
}

export async function moderateProductReview(
  productId: string,
  reviewId: string,
  input: ModerateProductReviewInput,
) {
  const _id = toObjectId(productId, 'product identifier');
  const result = await products.updateOne(
    { _id, 'reviews.id': reviewId },
    [
      {
        $set: {
          reviews: {
            $map: {
              input: { $ifNull: ['$reviews', []] },
              as: 'review',
              in: {
                $cond: [
                  { $eq: ['$$review.id', reviewId] },
                  { $mergeObjects: ['$$review', { $literal: { status: input.status, updatedAt: new Date() } }] },
                  '$$review',
                ],
              },
            },
          },
        },
      },
      ...refreshRatingStages(),
    ],
  );

  if (result.matchedCount !== 1) {
    throw new ReviewServiceError(404, 'Review was not found.');
  }

  return { id: reviewId, status: input.status };
}
