import { ObjectId, type Document } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument } from '../product/product.types.js';

const orders = database.collection<OrderDocument>('orders');
const products = database.collection<ProductDocument>('products');

export class SellerDashboardServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'SellerDashboardServiceError';
  }
}

interface SellerSummaryRow extends Document {
  grossSales?: number;
  platformCommission?: number;
  netEarnings?: number;
  totalOrders?: number;
  itemsSold?: number;
}

interface SellerProductStatsRow extends Document {
  totalProducts?: number;
  pendingProducts?: number;
  approvedProducts?: number;
  rejectedProducts?: number;
  archivedProducts?: number;
  totalReviews?: number;
  averageRating?: number;
}

interface SellerMonthlyRow extends Document {
  month: string;
  grossSales: number;
  platformCommission: number;
  netEarnings: number;
  orderCount: number;
  itemsSold: number;
}

interface SellerBestProductRow extends Document {
  productId: string;
  productName: string;
  category: string;
  thumbnailUrl: string;
  unitsSold: number;
  grossSales: number;
  platformCommission: number;
  netEarnings: number;
}

interface SellerSaleRow extends Document {
  orderId: string;
  orderNumber: string;
  purchasedAt: Date;
  productId: string;
  productName: string;
  category: string;
  thumbnailUrl: string;
  quantity: number;
  grossSale: number;
  platformCommission: number;
  netEarnings: number;
  currency: string;
  paymentProvider: string | null;
}

interface SellerSalesFacet extends Document {
  sales: SellerSaleRow[];
  metadata: Array<{
    totalItems: number;
  }>;
}

function normalizeSellerId(sellerId: string): string {
  if (!/^[a-f\d]{24}$/i.test(sellerId)) {
    throw new SellerDashboardServiceError(403, 'Invalid Seller account.');
  }

  return new ObjectId(sellerId).toHexString();
}

// Only successfully paid Orders are included.
// The Seller ID always comes from the authenticated session.
function createSellerSalesPipeline(sellerId: string): Document[] {
  return [
    {
      $match: {
        paymentStatus: 'paid',
        'items.seller.sellerId': sellerId,
      },
    },
    {
      $unwind: '$items',
    },
    {
      $match: {
        'items.seller.sellerId': sellerId,
      },
    },
    {
      // payment.paidAt is authoritative.
      // updatedAt is a fallback for older paid records.
      $set: {
        saleDate: {
          $ifNull: ['$payment.paidAt', '$updatedAt'],
        },
      },
    },
  ];
}

export async function getSellerDashboardOverview(sellerId: string) {
  const normalizedSellerId = normalizeSellerId(sellerId);

  const summaryPipeline = [
    ...createSellerSalesPipeline(normalizedSellerId),
    {
      $group: {
        _id: null,
        grossSales: {
          $sum: '$items.lineTotal',
        },
        platformCommission: {
          $sum: '$items.platformCommission',
        },
        netEarnings: {
          $sum: '$items.sellerEarnings',
        },
        itemsSold: {
          $sum: {
            $ifNull: ['$items.quantity', 1],
          },
        },
        orderIds: {
          $addToSet: '$_id',
        },
      },
    },
    {
      $project: {
        _id: 0,
        grossSales: 1,
        platformCommission: 1,
        netEarnings: 1,
        itemsSold: 1,
        totalOrders: {
          $size: '$orderIds',
        },
      },
    },
  ];

  const summaryRows = await orders
    .aggregate<SellerSummaryRow>(summaryPipeline)
    .toArray();

  const summary = summaryRows[0] ?? {
    grossSales: 0,
    platformCommission: 0,
    netEarnings: 0,
    totalOrders: 0,
    itemsSold: 0,
  };

  // Current month plus the previous eleven calendar months.
  const now = new Date();

  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1),
  );

  const monthlyPipeline = [
    ...createSellerSalesPipeline(normalizedSellerId),
    {
      $match: {
        saleDate: {
          $gte: firstMonth,
        },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: {
            format: '%Y-%m',
            date: '$saleDate',
            timezone: 'UTC',
          },
        },
        grossSales: {
          $sum: '$items.lineTotal',
        },
        platformCommission: {
          $sum: '$items.platformCommission',
        },
        netEarnings: {
          $sum: '$items.sellerEarnings',
        },
        itemsSold: {
          $sum: {
            $ifNull: ['$items.quantity', 1],
          },
        },
        orderIds: {
          $addToSet: '$_id',
        },
      },
    },
    {
      $project: {
        _id: 0,
        month: '$_id',
        grossSales: 1,
        platformCommission: 1,
        netEarnings: 1,
        itemsSold: 1,
        orderCount: {
          $size: '$orderIds',
        },
      },
    },
    {
      $sort: {
        month: 1,
      },
    },
  ];

  const monthly = await orders
    .aggregate<SellerMonthlyRow>(monthlyPipeline)
    .toArray();

  const bestProductsPipeline = [
    ...createSellerSalesPipeline(normalizedSellerId),
    {
      $group: {
        _id: '$items.productId',
        productId: {
          $first: '$items.productId',
        },
        productName: {
          $first: '$items.productName',
        },
        category: {
          $first: '$items.category',
        },
        thumbnailUrl: {
          $first: '$items.thumbnailUrl',
        },
        unitsSold: {
          $sum: {
            $ifNull: ['$items.quantity', 1],
          },
        },
        grossSales: {
          $sum: '$items.lineTotal',
        },
        platformCommission: {
          $sum: '$items.platformCommission',
        },
        netEarnings: {
          $sum: '$items.sellerEarnings',
        },
      },
    },
    {
      $sort: {
        unitsSold: -1,
        grossSales: -1,
      },
    },
    {
      $limit: 5,
    },
    {
      $project: {
        _id: 0,
        productId: 1,
        productName: 1,
        category: 1,
        thumbnailUrl: 1,
        unitsSold: 1,
        grossSales: 1,
        platformCommission: 1,
        netEarnings: 1,
      },
    },
  ];

  const bestSellingProducts = await orders
    .aggregate<SellerBestProductRow>(bestProductsPipeline)
    .toArray();

  const productSummaryRows = await products
    .aggregate<SellerProductStatsRow>([
      {
        $match: {
          sellerId: normalizedSellerId,
        },
      },
      {
        $group: {
          _id: null,
          totalProducts: {
            $sum: 1,
          },
          pendingProducts: {
            $sum: {
              $cond: [{ $eq: ['$status', 'pending'] }, 1, 0],
            },
          },
          approvedProducts: {
            $sum: {
              $cond: [{ $eq: ['$status', 'approved'] }, 1, 0],
            },
          },
          rejectedProducts: {
            $sum: {
              $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0],
            },
          },
          archivedProducts: {
            $sum: {
              $cond: [{ $eq: ['$status', 'archived'] }, 1, 0],
            },
          },
          totalReviews: {
            $sum: {
              $ifNull: ['$reviewCount', 0],
            },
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
      {
        $project: {
          _id: 0,
          totalProducts: 1,
          pendingProducts: 1,
          approvedProducts: 1,
          rejectedProducts: 1,
          archivedProducts: 1,
          totalReviews: 1,
          averageRating: {
            $cond: [
              { $gt: ['$totalReviews', 0] },
              { $divide: ['$ratingPoints', '$totalReviews'] },
              0,
            ],
          },
        },
      },
    ])
    .toArray();

  const productSummary = productSummaryRows[0] ?? {
    totalProducts: 0,
    pendingProducts: 0,
    approvedProducts: 0,
    rejectedProducts: 0,
    archivedProducts: 0,
    totalReviews: 0,
    averageRating: 0,
  };

  return {
    productStats: {
      totalProducts: productSummary.totalProducts ?? 0,
      pendingProducts: productSummary.pendingProducts ?? 0,
      approvedProducts: productSummary.approvedProducts ?? 0,
      rejectedProducts: productSummary.rejectedProducts ?? 0,
      archivedProducts: productSummary.archivedProducts ?? 0,
      totalReviews: productSummary.totalReviews ?? 0,
      averageRating: productSummary.averageRating ?? 0,
    },
    summary: {
      grossSales: summary.grossSales ?? 0,
      platformCommission: summary.platformCommission ?? 0,
      netEarnings: summary.netEarnings ?? 0,
      totalOrders: summary.totalOrders ?? 0,
      itemsSold: summary.itemsSold ?? 0,
      currency: 'USD',
    },
    monthly,
    bestSellingProducts,
    monthlyPeriod: {
      from: firstMonth,
      to: now,
    },
  };
}

export async function getSellerSalesHistory(
  sellerId: string,
  page: number,
  limit: number,
) {
  const normalizedSellerId = normalizeSellerId(sellerId);

  const skip = (page - 1) * limit;

  const pipeline = [
    ...createSellerSalesPipeline(normalizedSellerId),
    {
      $facet: {
        sales: [
          {
            $sort: {
              saleDate: -1,
              _id: -1,
              'items.productId': 1,
            },
          },
          {
            $skip: skip,
          },
          {
            $limit: limit,
          },
          {
            $project: {
              _id: 0,
              orderId: {
                $toString: '$_id',
              },
              orderNumber: 1,
              purchasedAt: '$saleDate',
              productId: '$items.productId',
              productName: '$items.productName',
              category: '$items.category',
              thumbnailUrl: '$items.thumbnailUrl',
              quantity: {
                $ifNull: ['$items.quantity', 1],
              },
              grossSale: '$items.lineTotal',
              platformCommission: '$items.platformCommission',
              netEarnings: '$items.sellerEarnings',
              currency: 1,
              paymentProvider: '$payment.provider',
            },
          },
        ],
        metadata: [
          {
            $count: 'totalItems',
          },
        ],
      },
    },
  ];

  const results = await orders
    .aggregate<SellerSalesFacet>(pipeline)
    .toArray();

  const result = results[0];

  const sales = result?.sales ?? [];
  const totalItems = result?.metadata[0]?.totalItems ?? 0;
  const totalPages = Math.ceil(totalItems / limit);

  return {
    sales,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasPreviousPage: page > 1 && totalItems > 0,
      hasNextPage: page < totalPages,
    },
  };
}
