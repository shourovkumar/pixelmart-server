import { ObjectId, type Document } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { ProductDocument } from '../product/product.types.js';
import type { ShowcaseListQuery } from './showcase.validation.js';

interface SellerShowcaseUserDocument {
  _id: ObjectId;
  name?: string;
  image?: string | null;
  role: string;
  accountStatus: string;
  sellerApplication?: {
    storeName: string;
    storeDescription: string;
    storeImage?: string | null;
    status: string;
    appliedAt?: Date;
    reviewedAt?: Date | null;
  };
}

interface PublicCreator {
  id: string;
  ownerName: string;
  image: string | null;
  storeName: string;
  description: string;
  approvedAt: Date | null;
  productCount: number;
  totalSales: number;
  averageRating: number;
  reviewCount: number;
}

interface FeaturedReview {
  id: string;
  productId: string;
  productName: string;
  thumbnailUrl: string;
  buyerName: string;
  rating: number;
  comment: string;
  verifiedPurchase: true;
  createdAt: Date;
}

interface ShowcaseFacet<T> {
  items: T[];
  metadata: Array<{ total: number }>;
}

function getPagination(total: number, page: number, limit: number) {
  return {
    total,
    currentPage: page,
    pageSize: limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Looks up verified paid Order items for one Product.
 * Refunded Orders are excluded by paymentStatus.
 */
function createPaidProductSalesLookup(): Document {
  return {
    $lookup: {
      from: 'orders',
      localField: 'productIdForSales',
      foreignField: 'items.productId',
      let: {
        productIdForSales: '$productIdForSales',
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
                '$$productIdForSales',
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
  };
}

/**
 * Public Creator Showcase.
 *
 * Only active Sellers with approved applications and at least
 * one approved product are included.
 *
 * Contact details and private account information are never projected.
 */
export async function listPublicCreators(input: ShowcaseListQuery) {
  const users = database.collection<SellerShowcaseUserDocument>('user');

  const skip = (input.page - 1) * input.limit;

  const pipeline: Document[] = [
    {
      $match: {
        role: 'seller',
        accountStatus: 'active',
        'sellerApplication.status': 'approved',
      },
    },
    {
      $lookup: {
        from: 'products',
        let: { sellerId: { $toString: '$_id' } },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$sellerId', '$$sellerId'] },
                  { $eq: ['$status', 'approved'] },
                ],
              },
            },
          },
          {
            $addFields: {
              productIdForSales: {
                $toString: '$_id',
              },
            },
          },
          createPaidProductSalesLookup(),
          {
            $addFields: {
              verifiedTotalSales: {
                $ifNull: [
                  { $arrayElemAt: ['$paidSales.totalSales', 0] },
                  0,
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              productCount: { $sum: 1 },
              totalSales: {
                $sum: '$verifiedTotalSales',
              },
              reviewCount: {
                $sum: { $ifNull: ['$reviewCount', 0] },
              },
              ratingPoints: {
                $sum: {
                  $multiply: [
                    { $ifNull: ['$averageRating', 0] },
                    { $ifNull: ['$reviewCount', 0] },
                  ],
                },
              },
            },
          },
        ],
        as: 'productStats',
      },
    },
    {
      $set: {
        creatorStats: { $arrayElemAt: ['$productStats', 0] },
      },
    },
    {
      $match: {
        'creatorStats.productCount': { $gt: 0 },
      },
    },
    {
      $sort: {
        'creatorStats.totalSales': -1,
        'creatorStats.reviewCount': -1,
        'sellerApplication.reviewedAt': -1,
      },
    },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: input.limit },
          {
            $project: {
              _id: 0,
              id: { $toString: '$_id' },
              ownerName: {
                $ifNull: ['$name', '$sellerApplication.storeName'],
              },
              image: {
                $ifNull: [
                  '$sellerApplication.storeImage',
                  { $ifNull: ['$image', null] },
                ],
              },
              storeName: '$sellerApplication.storeName',
              description: '$sellerApplication.storeDescription',
              approvedAt: {
                $ifNull: [
                  '$sellerApplication.reviewedAt',
                  '$sellerApplication.appliedAt',
                ],
              },
              productCount: '$creatorStats.productCount',
              totalSales: '$creatorStats.totalSales',
              reviewCount: '$creatorStats.reviewCount',
              averageRating: {
                $cond: [
                  { $gt: ['$creatorStats.reviewCount', 0] },
                  {
                    $round: [
                      {
                        $divide: [
                          '$creatorStats.ratingPoints',
                          '$creatorStats.reviewCount',
                        ],
                      },
                      1,
                    ],
                  },
                  0,
                ],
              },
            },
          },
        ],
        metadata: [{ $count: 'total' }],
      },
    },
  ];

  const results = await users
    .aggregate<ShowcaseFacet<PublicCreator>>(pipeline)
    .toArray();

  const result = results[0];
  const total = result?.metadata[0]?.total ?? 0;

  return {
    creators: result?.items ?? [],
    pagination: getPagination(total, input.page, input.limit),
  };
}


/**
 * Return a public storefront for an active, approved creator.
 *
 * Product statistics use the exact same sellerId and approved-status
 * filter as the public marketplace product listing.
 */
export async function getPublicCreator(creatorId: string) {
  const users = database.collection<SellerShowcaseUserDocument>('user');
  const products = database.collection<ProductDocument>('products');

  const [creator, stats] = await Promise.all([
    users.findOne({
      _id: new ObjectId(creatorId),
      role: 'seller',
      accountStatus: 'active',
      'sellerApplication.status': 'approved',
    }),

    products.aggregate<{
      productCount: number;
      totalSales: number;
      reviewCount: number;
      ratingPoints: number;
    }>([
      {
        $match: {
          sellerId: creatorId,
          status: 'approved',
        },
      },
      {
        $addFields: {
          productIdForSales: {
            $toString: '$_id',
          },
        },
      },
      createPaidProductSalesLookup(),
      {
        $addFields: {
          verifiedTotalSales: {
            $ifNull: [
              { $arrayElemAt: ['$paidSales.totalSales', 0] },
              0,
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          productCount: { $sum: 1 },
          totalSales: {
            $sum: '$verifiedTotalSales',
          },
          reviewCount: {
            $sum: { $ifNull: ['$reviewCount', 0] },
          },
          ratingPoints: {
            $sum: {
              $multiply: [
                { $ifNull: ['$averageRating', 0] },
                { $ifNull: ['$reviewCount', 0] },
              ],
            },
          },
        },
      },
    ]).next(),
  ]);

  const application = creator?.sellerApplication;

  if (!creator || !application || !stats || stats.productCount < 1) {
    return null;
  }

  return {
    id: creator._id.toString(),
    ownerName: creator.name || application.storeName,
    image: application.storeImage ?? creator.image ?? null,
    storeName: application.storeName,
    description: application.storeDescription,
    approvedAt: application.reviewedAt ?? application.appliedAt ?? null,
    productCount: stats.productCount,
    totalSales: stats.totalSales,
    reviewCount: stats.reviewCount,
    averageRating: stats.reviewCount > 0
      ? Math.round((stats.ratingPoints / stats.reviewCount) * 10) / 10
      : 0,
  };
}

/**
 * Homepage Customer Reviews.
 *
 * Only published, verified reviews belonging to approved products
 * can be returned to public visitors.
 */
export async function listHomepageReviews(input: ShowcaseListQuery) {
  const products = database.collection<ProductDocument>('products');

  const skip = (input.page - 1) * input.limit;

  const pipeline: Document[] = [
    {
      $match: {
        status: 'approved',
        'reviews.0': { $exists: true },
      },
    },
    {
      $unwind: '$reviews',
    },
    {
      $match: {
        'reviews.status': 'published',
        'reviews.verifiedPurchase': true,
      },
    },
    {
      $sort: {
        'reviews.createdAt': -1,
        _id: -1,
      },
    },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: input.limit },
          {
            $project: {
              _id: 0,
              id: '$reviews.id',
              productId: { $toString: '$_id' },
              productName: '$name',
              thumbnailUrl: '$thumbnailUrl',
              buyerName: '$reviews.buyerName',
              rating: '$reviews.rating',
              comment: '$reviews.comment',
              verifiedPurchase: '$reviews.verifiedPurchase',
              createdAt: '$reviews.createdAt',
            },
          },
        ],
        metadata: [{ $count: 'total' }],
      },
    },
  ];

  const results = await products
    .aggregate<ShowcaseFacet<FeaturedReview>>(pipeline)
    .toArray();

  const result = results[0];
  const total = result?.metadata[0]?.total ?? 0;

  return {
    reviews: result?.items ?? [],
    pagination: getPagination(total, input.page, input.limit),
  };
}
