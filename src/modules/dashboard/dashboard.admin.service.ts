import type { Document } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';
import type { ProductDocument } from '../product/product.types.js';

const users = database.collection<Document>('user');
const products = database.collection<ProductDocument>('products');
const orders = database.collection<OrderDocument>('orders');

interface RevenueRow extends Document {
  grossRevenue: number;
  platformCommission: number;
  sellerEarnings: number;
  paidOrders: number;
}

interface MonthlyRevenueRow extends Document {
  month: string;
  grossRevenue: number;
  platformCommission: number;
  sellerEarnings: number;
  paidOrders: number;
}

interface MonthlyRegistrationRow extends Document {
  month: string;
  registrations: number;
}

interface CategoryDistributionRow extends Document {
  category: string;
  productCount: number;
}

interface BestProductRow extends Document {
  productId: string;
  productName: string;
  category: string;
  thumbnailUrl: string;
  unitsSold: number;
  grossSales: number;
  platformCommission: number;
  sellerEarnings: number;
}

export async function getAdminDashboardOverview() {
  const now = new Date();

  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1),
  );

  const [
    totalUsers,
    buyers,
    sellers,
    admins,
    blockedUsers,
    totalProducts,
    pendingProducts,
    approvedProducts,
    rejectedProducts,
    archivedProducts,
    totalOrders,
    paidOrders,
    pendingPayments,
    reviewRequiredPayments,
    failedPayments,
    refundedOrders,
    completedOrders,
    revenueRows,
    monthlyRevenue,
    monthlyRegistrations,
    categoryDistribution,
    bestSellingProducts,
  ] = await Promise.all([
    users.countDocuments(),
    users.countDocuments({ role: 'buyer' }),
    users.countDocuments({ role: 'seller' }),
    users.countDocuments({ role: 'admin' }),
    users.countDocuments({ accountStatus: 'blocked' }),

    products.countDocuments(),
    products.countDocuments({ status: 'pending' }),
    products.countDocuments({ status: 'approved' }),
    products.countDocuments({ status: 'rejected' }),
    products.countDocuments({ status: 'archived' }),

    orders.countDocuments(),
    orders.countDocuments({ paymentStatus: 'paid' }),
    orders.countDocuments({ paymentStatus: 'pending' }),
    orders.countDocuments({ paymentStatus: 'review_required' }),
    orders.countDocuments({ paymentStatus: 'failed' }),
    orders.countDocuments({ paymentStatus: 'refunded' }),
    orders.countDocuments({ orderStatus: 'completed' }),

    orders.aggregate<RevenueRow>([
      {
        $match: {
          paymentStatus: 'paid',
        },
      },
      {
        $group: {
          _id: null,
          grossRevenue: { $sum: '$total' },
          platformCommission: { $sum: '$platformCommission' },
          sellerEarnings: { $sum: '$sellerEarnings' },
          paidOrders: { $sum: 1 },
        },
      },
    ]).toArray(),

    orders.aggregate<MonthlyRevenueRow>([
      {
        $match: {
          paymentStatus: 'paid',
        },
      },
      {
        $set: {
          revenueDate: {
            $ifNull: ['$payment.paidAt', '$updatedAt'],
          },
        },
      },
      {
        $match: {
          revenueDate: { $gte: firstMonth },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$revenueDate',
              timezone: 'UTC',
            },
          },
          grossRevenue: { $sum: '$total' },
          platformCommission: { $sum: '$platformCommission' },
          sellerEarnings: { $sum: '$sellerEarnings' },
          paidOrders: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          month: '$_id',
          grossRevenue: 1,
          platformCommission: 1,
          sellerEarnings: 1,
          paidOrders: 1,
        },
      },
      {
        $sort: { month: 1 },
      },
    ]).toArray(),

    users.aggregate<MonthlyRegistrationRow>([
      {
        $match: {
          createdAt: {
            $gte: firstMonth,
          },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m',
              date: '$createdAt',
              timezone: 'UTC',
            },
          },
          registrations: {
            $sum: 1,
          },
        },
      },
      {
        $project: {
          _id: 0,
          month: '$_id',
          registrations: 1,
        },
      },
      {
        $sort: {
          month: 1,
        },
      },
    ]).toArray(),

    products.aggregate<CategoryDistributionRow>([
      {
        $match: {
          status: 'approved',
        },
      },
      {
        $group: {
          _id: '$category',
          productCount: {
            $sum: 1,
          },
        },
      },
      {
        $project: {
          _id: 0,
          category: '$_id',
          productCount: 1,
        },
      },
      {
        $sort: {
          productCount: -1,
          category: 1,
        },
      },
    ]).toArray(),

    orders.aggregate<BestProductRow>([
      {
        $match: {
          paymentStatus: 'paid',
        },
      },
      {
        $unwind: '$items',
      },
      {
        $group: {
          _id: '$items.productId',
          productId: { $first: '$items.productId' },
          productName: { $first: '$items.productName' },
          category: { $first: '$items.category' },
          thumbnailUrl: { $first: '$items.thumbnailUrl' },
          unitsSold: {
            $sum: { $ifNull: ['$items.quantity', 1] },
          },
          grossSales: { $sum: '$items.lineTotal' },
          platformCommission: { $sum: '$items.platformCommission' },
          sellerEarnings: { $sum: '$items.sellerEarnings' },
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
          sellerEarnings: 1,
        },
      },
    ]).toArray(),
  ]);

  const revenue = revenueRows[0] ?? {
    grossRevenue: 0,
    platformCommission: 0,
    sellerEarnings: 0,
    paidOrders: 0,
  };

  return {
    users: {
      total: totalUsers,
      buyers,
      sellers,
      admins,
      blocked: blockedUsers,
    },
    products: {
      total: totalProducts,
      pending: pendingProducts,
      approved: approvedProducts,
      rejected: rejectedProducts,
      archived: archivedProducts,
    },
    orders: {
      total: totalOrders,
      completed: completedOrders,
      paid: paidOrders,
      pendingPayments,
      reviewRequiredPayments,
      failedPayments,
      refunded: refundedOrders,
    },
    revenue: {
      grossRevenue: revenue.grossRevenue,
      platformCommission: revenue.platformCommission,
      sellerEarnings: revenue.sellerEarnings,
      paidOrders: revenue.paidOrders,
      currency: 'USD',
    },
    monthlyRevenue,
    monthlyRegistrations,
    categoryDistribution,
    bestSellingProducts,
    monthlyPeriod: {
      from: firstMonth,
      to: now,
    },
  };
}
