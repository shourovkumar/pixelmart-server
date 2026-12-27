import { ObjectId, type Document } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';

const users = database.collection<AdminUserRecord>('user');
const orders = database.collection<OrderDocument>('orders');

interface AdminUserRecord extends Document {
  _id?: ObjectId;
  name?: string;
  email?: string;
  role?: string;
  accountStatus?: string;
  image?: string | null;
  createdAt?: Date;
}

interface UserListInput {
  page: number;
  limit: number;
  search?: string;
  role?: 'buyer' | 'seller' | 'admin';
  accountStatus?: 'active' | 'blocked';
}

interface OrderListInput {
  page: number;
  limit: number;
  search?: string;
  orderStatus?: 'pending_payment' | 'completed' | 'cancelled' | 'expired' | 'refunded';
  paymentStatus?: 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'review_required' | 'refunded';
}

export class AdminManagementServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AdminManagementServiceError';
  }
}

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function normalizeObjectId(value: string, label: string): ObjectId {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new AdminManagementServiceError(400, `Invalid ${label}.`);
  }

  return new ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeAdminUser(user: AdminUserRecord) {
  return {
    id: user._id?.toHexString() ?? '',
    name: user.name ?? 'Unnamed user',
    email: user.email ?? '',
    role: user.role ?? 'buyer',
    accountStatus: user.accountStatus ?? 'active',
    image: user.image ?? null,
    createdAt: user.createdAt ?? null,
  };
}

export async function listAdminUsers(input: UserListInput) {
  const filter: Document = {};

  if (input.role) {
    filter.role = input.role;
  }

  if (input.accountStatus) {
    filter.accountStatus = input.accountStatus;
  }

  if (input.search) {
    const search = new RegExp(escapeRegex(input.search), 'i');

    filter.$or = [
      { name: search },
      { email: search },
    ];
  }

  const skip = (input.page - 1) * input.limit;

  if (!Number.isSafeInteger(skip)) {
    throw new AdminManagementServiceError(400, 'Requested page is too large.');
  }

  const [records, totalItems] = await Promise.all([
    users
      .find(filter, {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          accountStatus: 1,
          image: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    users.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(totalItems / input.limit);

  return {
    users: records.map(serializeAdminUser),
    pagination: {
      page: input.page,
      limit: input.limit,
      totalItems,
      totalPages,
      hasPreviousPage: input.page > 1 && totalItems > 0,
      hasNextPage: input.page < totalPages,
    },
  };
}

export async function updateAdminUserAccountStatus(
  userId: string,
  adminId: string,
  accountStatus: 'active' | 'blocked',
) {
  const targetId = normalizeObjectId(userId, 'User identifier');
  const currentAdminId = normalizeObjectId(adminId, 'Admin identifier');

  if (targetId.equals(currentAdminId)) {
    throw new AdminManagementServiceError(
      409,
      'You cannot change your own account status.',
    );
  }

  const targetUser = await users.findOne(
    { _id: targetId },
    {
      projection: {
        name: 1,
        email: 1,
        role: 1,
        accountStatus: 1,
        image: 1,
        createdAt: 1,
      },
    },
  );

  if (!targetUser) {
    throw new AdminManagementServiceError(404, 'User was not found.');
  }

  if (targetUser.role === 'admin') {
    throw new AdminManagementServiceError(
      403,
      'Admin accounts cannot be blocked or modified through this action.',
    );
  }

  if (targetUser.role !== 'buyer' && targetUser.role !== 'seller') {
    throw new AdminManagementServiceError(
      409,
      'This account has an unsupported role.',
    );
  }

  if ((targetUser.accountStatus ?? 'active') === accountStatus) {
    return {
      user: serializeAdminUser(targetUser),
      changed: false,
    };
  }

  const now = new Date();

  const result = await users.updateOne(
    {
      _id: targetId,
      role: { $in: ['buyer', 'seller'] },
      accountStatus: targetUser.accountStatus ?? 'active',
    },
    {
      $set: {
        accountStatus,
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminManagementServiceError(
      409,
      'The account changed during this operation. Refresh and try again.',
    );
  }

  const updatedUser = await users.findOne(
    { _id: targetId },
    {
      projection: {
        name: 1,
        email: 1,
        role: 1,
        accountStatus: 1,
        image: 1,
        createdAt: 1,
      },
    },
  );

  if (!updatedUser) {
    throw new AdminManagementServiceError(
      500,
      'The account was updated but could not be retrieved.',
    );
  }

  return {
    user: serializeAdminUser(updatedUser),
    changed: true,
  };
}

function serializeAdminOrder(order: OrderDocument) {
  return {
    id: order._id.toHexString(),
    orderNumber: order.orderNumber,
    buyer: {
      name: order.buyer.name,
      email: order.buyer.email,
    },
    items: order.items.map(item => ({
      productId: item.productId,
      productName: item.productName,
      category: item.category,
      thumbnailUrl: item.thumbnailUrl,
      sellerName: item.seller.sellerName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      platformCommission: item.platformCommission,
      sellerEarnings: item.sellerEarnings,
    })),
    itemCount: order.itemCount,
    currency: order.currency,
    subtotal: order.subtotal,
    total: order.total,
    platformCommission: order.platformCommission,
    sellerEarnings: order.sellerEarnings,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    payment: {
      provider: order.payment.provider,
      transactionId: order.payment.transactionId,
      paidAt: order.payment.paidAt,
    },
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    expiresAt: order.expiresAt,
  };
}

export async function listAdminOrders(input: OrderListInput) {
  const filter: Document = {};

  if (input.orderStatus) {
    filter.orderStatus = input.orderStatus;
  }

  if (input.paymentStatus) {
    filter.paymentStatus = input.paymentStatus;
  }

  if (input.search) {
    const search = new RegExp(escapeRegex(input.search), 'i');

    filter.$or = [
      { orderNumber: search },
      { 'buyer.name': search },
      { 'buyer.email': search },
      { 'payment.transactionId': search },
    ];
  }

  const skip = (input.page - 1) * input.limit;

  if (!Number.isSafeInteger(skip)) {
    throw new AdminManagementServiceError(400, 'Requested page is too large.');
  }

  const [records, totalItems] = await Promise.all([
    orders
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    orders.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(totalItems / input.limit);

  return {
    orders: records.map(serializeAdminOrder),
    pagination: {
      page: input.page,
      limit: input.limit,
      totalItems,
      totalPages,
      hasPreviousPage: input.page > 1 && totalItems > 0,
      hasNextPage: input.page < totalPages,
    },
  };
}
