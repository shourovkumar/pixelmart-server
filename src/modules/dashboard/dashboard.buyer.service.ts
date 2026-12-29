import { ObjectId, type Document } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument } from '../product/product.types.js';
import type { BuyerDownloadEventDocument } from '../order/order.download.types.js';

const orders = database.collection<OrderDocument>('orders');
const products = database.collection<ProductDocument>('products');

const downloadEvents =
  database.collection<BuyerDownloadEventDocument>(
    'buyer_download_events',
  );

export class BuyerDashboardServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'BuyerDashboardServiceError';
  }
}

interface BuyerPurchaseSummaryRow extends Document {
  totalPurchases: number;
  totalSpent: number;
  itemsPurchased: number;
}

interface BuyerRecentPurchaseRow extends Document {
  orderId: string;
  orderNumber: string;
  total: number;
  currency: string;
  itemCount: number;
  purchasedAt: Date;
  productNames: string[];
}

interface BuyerReviewCountRow extends Document {
  total: number;
}

function normalizeBuyerId(buyerId: string): string {
  if (!/^[a-f\d]{24}$/i.test(buyerId)) {
    throw new BuyerDashboardServiceError(
      403,
      'Invalid Buyer account.',
    );
  }

  return new ObjectId(buyerId).toHexString();
}

/**
 * All Buyer metrics are restricted to the authenticated Buyer.
 *
 * Purchases and spending include completed, successfully paid Orders.
 * Download statistics count successfully issued private download links.
 * They do not claim that a file transfer was completed by the browser.
 */
export async function getBuyerDashboardOverview(buyerId: string) {
  const normalizedBuyerId = normalizeBuyerId(buyerId);

  const paidOrderFilter = {
    'buyer.userId': normalizedBuyerId,
    paymentStatus: 'paid',
    orderStatus: 'completed',
  };

  const [
    purchaseSummaryRows,
    recentPurchases,
    downloadLinksIssued,
    recentDownloadEvents,
    reviewRows,
  ] = await Promise.all([
    orders.aggregate<BuyerPurchaseSummaryRow>([
      {
        $match: paidOrderFilter,
      },
      {
        $group: {
          _id: null,
          totalPurchases: {
            $sum: 1,
          },
          totalSpent: {
            $sum: '$total',
          },
          itemsPurchased: {
            $sum: {
              $ifNull: ['$itemCount', 0],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalPurchases: 1,
          totalSpent: 1,
          itemsPurchased: 1,
        },
      },
    ]).toArray(),

    orders.aggregate<BuyerRecentPurchaseRow>([
      {
        $match: paidOrderFilter,
      },
      {
        $sort: {
          'payment.paidAt': -1,
          updatedAt: -1,
        },
      },
      {
        $limit: 5,
      },
      {
        $project: {
          _id: 0,
          orderId: {
            $toString: '$_id',
          },
          orderNumber: 1,
          total: 1,
          currency: 1,
          itemCount: 1,
          purchasedAt: {
            $ifNull: ['$payment.paidAt', '$updatedAt'],
          },
          productNames: {
            $map: {
              input: {
                $slice: ['$items', 3],
              },
              as: 'item',
              in: '$$item.productName',
            },
          },
        },
      },
    ]).toArray(),

    downloadEvents.countDocuments({
      buyerId: normalizedBuyerId,
    }),

    downloadEvents
      .find(
        {
          buyerId: normalizedBuyerId,
        },
        {
          projection: {
            _id: 0,
            buyerId: 0,
          },
        },
      )
      .sort({
        createdAt: -1,
      })
      .limit(5)
      .toArray(),

    products.aggregate<BuyerReviewCountRow>([
      {
        $unwind: '$reviews',
      },
      {
        $match: {
          'reviews.userId': normalizedBuyerId,
        },
      },
      {
        $count: 'total',
      },
    ]).toArray(),
  ]);

  const purchaseSummary = purchaseSummaryRows[0] ?? {
    totalPurchases: 0,
    totalSpent: 0,
    itemsPurchased: 0,
  };

  const totalReviews = reviewRows[0]?.total ?? 0;

  return {
    summary: {
      totalPurchases: purchaseSummary.totalPurchases,
      totalSpent: purchaseSummary.totalSpent,
      itemsPurchased: purchaseSummary.itemsPurchased,
      downloadLinksIssued,
      totalReviews,
      currency: 'USD',
    },
    recentPurchases,
    recentDownloads: recentDownloadEvents.map(event => ({
      orderNumber: event.orderNumber,
      productName: event.productName,
      fileName: event.fileName,
      createdAt: event.createdAt,
    })),
    downloadMetricDescription:
      'Counts successfully generated private download links, not confirmed completed file transfers.',
  };
}
