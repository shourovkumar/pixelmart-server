import type { ClientSession, Filter } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

const orders = database.collection<OrderDocument>('orders');

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const TRANSACTION_OPTIONS = {
  readPreference: 'primary' as const,

  readConcern: {
    level: 'snapshot' as const,
  },

  writeConcern: {
    w: 'majority' as const,
  },
};

// Includes both newly expired Orders and legacy Orders
// whose Order Status was expired but Payment Status stayed pending.
async function expireMatchingPendingOrders(
  additionalFilter: Filter<OrderDocument>,
  now: Date,
  session: ClientSession,
): Promise<number> {
  const expirationFilter: Filter<OrderDocument> = {
    ...additionalFilter,

    orderStatus: {
      $in: ['pending_payment', 'expired'],
    },

    paymentStatus: 'pending',

    expiresAt: {
      $lte: now,
    },
  };

  const expiredOrders = await orders
    .find(expirationFilter, {
      session,

      projection: {
        _id: 1,
      },
    })
    .toArray();

  if (expiredOrders.length === 0) {
    return 0;
  }

  const orderIds = expiredOrders.map(order => order._id);

  const orderUpdate = await orders.updateMany(
    {
      ...expirationFilter,

      _id: {
        $in: orderIds,
      },
    },
    {
      $set: {
        orderStatus: 'expired',

        paymentStatus: 'expired',

        updatedAt: now,
      },
    },
    {
      session,
    },
  );

  // Expire unfinished Payment Attempts and release
  // the unique active Payment lock.
  await paymentAttempts.updateMany(
    {
      orderId: {
        $in: orderIds,
      },

      status: {
        $in: ['initiating', 'pending'],
      },
    },
    {
      $set: {
        status: 'expired',

        gatewayStatus: 'ORDER_EXPIRED',

        failureReason: 'The associated Order expired before payment was confirmed.',

        activeOrderKey: null,

        updatedAt: now,
      },
    },
    {
      session,
    },
  );

  return orderUpdate.modifiedCount;
}

// Scheduled Order and Payment expiration task.
export async function expirePendingOrders(now: Date = new Date()): Promise<number> {
  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      return expireMatchingPendingOrders({}, now, session);
    }, TRANSACTION_OPTIONS);

    return result ?? 0;
  } finally {
    await session.endSession();
  }
}

// Used during new Checkout creation inside the existing
// Order MongoDB transaction.
export async function expirePendingOrdersForCart(
  buyerId: string,
  cartFingerprint: string,
  now: Date,
  session: ClientSession,
): Promise<number> {
  return expireMatchingPendingOrders(
    {
      'buyer.userId': buyerId,

      cartFingerprint,
    },
    now,
    session,
  );
}
