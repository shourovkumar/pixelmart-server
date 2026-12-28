import { ObjectId, type Document } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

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
  adminManagementRevision?: number;
  sellerApplication?: {
    status?: string;
  };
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
    sellerApplicationStatus: user.sellerApplication?.status ?? null,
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

  const [records, totalItems, activeAdminCount] = await Promise.all([
    users
      .find(filter, {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          accountStatus: 1,
          image: 1,
          createdAt: 1,
          'sellerApplication.status': 1,
        },
      })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    users.countDocuments(filter),
    users.countDocuments({
      role: 'admin',
      accountStatus: 'active',
    }),
  ]);

  const totalPages = Math.ceil(totalItems / input.limit);

  return {
    users: records.map(serializeAdminUser),
    activeAdminCount,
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
): Promise<{
  user: ReturnType<typeof serializeAdminUser>;
  changed: boolean;
}> {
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
        'sellerApplication.status': 1,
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
        'sellerApplication.status': 1,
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

/**
 * Change a user's platform role.
 *
 * Role changes are serialized through an existing active Admin record
 * inside a MongoDB transaction. This prevents concurrent requests from
 * demoting the last active Admin.
 *
 * Seller access can only be granted when the Seller application
 * has already been approved.
 */
export async function updateAdminUserRole(
  userId: string,
  adminId: string,
  nextRole: 'buyer' | 'seller' | 'admin',
): Promise<{
  user: ReturnType<typeof serializeAdminUser>;
  changed: boolean;
}> {
  const targetId = normalizeObjectId(userId, 'User identifier');
  const currentAdminId = normalizeObjectId(adminId, 'Admin identifier');

  if (targetId.equals(currentAdminId)) {
    throw new AdminManagementServiceError(
      409,
      'You cannot change your own role.',
    );
  }

  const session = mongoClient.startSession();

  let outcome: {
    user: ReturnType<typeof serializeAdminUser>;
    changed: boolean;
  } | null = null;

  try {
    await session.withTransaction(async () => {
      // Shared write lock: concurrent role changes must serialize here.
      const lockAdmin = await users.findOne(
        {
          role: 'admin',
          accountStatus: 'active',
        },
        {
          session,
          sort: { _id: 1 },
          projection: { _id: 1 },
        },
      );

      if (!lockAdmin?._id) {
        throw new AdminManagementServiceError(
          409,
          'No active Admin account is available to authorize this operation.',
        );
      }

      const lockResult = await users.updateOne(
        {
          _id: lockAdmin._id,
          role: 'admin',
          accountStatus: 'active',
        },
        {
          $inc: { adminManagementRevision: 1 },
        },
        { session },
      );

      if (lockResult.modifiedCount !== 1) {
        throw new AdminManagementServiceError(
          409,
          'Admin accounts changed during this operation. Refresh and try again.',
        );
      }

      const targetUser = await users.findOne(
        { _id: targetId },
        {
          session,
          projection: {
            name: 1,
            email: 1,
            role: 1,
            accountStatus: 1,
            image: 1,
            createdAt: 1,
            'sellerApplication.status': 1,
          },
        },
      );

      if (!targetUser) {
        throw new AdminManagementServiceError(
          404,
          'User was not found.',
        );
      }

      const currentRole = targetUser.role ?? 'buyer';
      const currentStatus = targetUser.accountStatus ?? 'active';

      if (
        currentRole !== 'buyer' &&
        currentRole !== 'seller' &&
        currentRole !== 'admin'
      ) {
        throw new AdminManagementServiceError(
          409,
          'This account has an unsupported role.',
        );
      }

      if (currentRole === nextRole) {
        outcome = {
          user: serializeAdminUser(targetUser),
          changed: false,
        };

        return;
      }

      if (
        nextRole === 'seller' &&
        targetUser.sellerApplication?.status !== 'approved'
      ) {
        throw new AdminManagementServiceError(
          403,
          'Only users with an approved Seller application can become Sellers.',
        );
      }

      if (nextRole === 'admin' && currentStatus !== 'active') {
        throw new AdminManagementServiceError(
          409,
          'A blocked account cannot be promoted to Admin.',
        );
      }

      // Protect the last active Admin from demotion.
      if (
        currentRole === 'admin' &&
        nextRole !== 'admin' &&
        currentStatus === 'active'
      ) {
        const activeAdminCount = await users.countDocuments(
          {
            role: 'admin',
            accountStatus: 'active',
          },
          { session },
        );

        if (activeAdminCount <= 1) {
          throw new AdminManagementServiceError(
            409,
            'The last active Admin cannot be demoted.',
          );
        }
      }

      const now = new Date();

      const result = await users.updateOne(
        {
          _id: targetId,
          role: currentRole,
          accountStatus: currentStatus,
        },
        {
          $set: {
            role: nextRole,
            updatedAt: now,
          },
        },
        { session },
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
          session,
          projection: {
            name: 1,
            email: 1,
            role: 1,
            accountStatus: 1,
            image: 1,
            createdAt: 1,
            'sellerApplication.status': 1,
          },
        },
      );

      if (!updatedUser) {
        throw new AdminManagementServiceError(
          500,
          'The role was updated but the account could not be retrieved.',
        );
      }

      outcome = {
        user: serializeAdminUser(updatedUser),
        changed: true,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!outcome) {
    throw new AdminManagementServiceError(
      500,
      'The role update did not produce a result.',
    );
  }

  return outcome;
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
