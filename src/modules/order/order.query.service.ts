import { ObjectId } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from './order.types.js';
import type { ListMyOrdersInput } from './order.validation.js';

const orders = database.collection<OrderDocument>('orders');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export class OrderQueryServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'OrderQueryServiceError';
  }
}

function getBuyerId(userId: string): string {
  if (
    typeof userId !== 'string' ||
    !OBJECT_ID_PATTERN.test(userId)
  ) {
    throw new OrderQueryServiceError(
      401,
      'Invalid authenticated user identifier.',
    );
  }

  return new ObjectId(userId).toHexString();
}

// Retrieve the authenticated Buyer's Order History.
export async function listBuyerOrders(
  userId: string,
  input: ListMyOrdersInput,
): Promise<{
  orders: OrderDocument[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}> {
  const buyerId = getBuyerId(userId);

  const skip = (input.page - 1) * input.limit;

  if (!Number.isSafeInteger(skip)) {
    throw new OrderQueryServiceError(
      400,
      'Requested Order page is too large.',
    );
  }

  // Buyers can only retrieve their own Orders.
  const filter = {
    'buyer.userId': buyerId,
  };

  const [buyerOrders, totalItems] = await Promise.all([
    orders
      .find(filter)
      .sort({
        createdAt: -1,
        _id: -1,
      })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    orders.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(
    totalItems / input.limit,
  );

  return {
    orders: buyerOrders,

    pagination: {
      page: input.page,
      limit: input.limit,
      totalItems,
      totalPages,
      hasNextPage: input.page < totalPages,
      hasPreviousPage: input.page > 1,
    },
  };
}

// Retrieve one Order belonging to the authenticated Buyer.
export async function getBuyerOrderById(
  userId: string,
  orderId: string,
): Promise<OrderDocument> {
  const buyerId = getBuyerId(userId);

  if (
    typeof orderId !== 'string' ||
    !OBJECT_ID_PATTERN.test(orderId)
  ) {
    throw new OrderQueryServiceError(
      400,
      'Invalid Order identifier.',
    );
  }

  const order = await orders.findOne({
    _id: new ObjectId(orderId),
    'buyer.userId': buyerId,
  });

  if (!order) {
    throw new OrderQueryServiceError(
      404,
      'Order was not found.',
    );
  }

  return order;
}
