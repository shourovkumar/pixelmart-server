import { database } from '../../database/mongodb.js';

import type { OrderDocument } from './order.types.js';

// Initialize indexes after MongoDB connects.
export async function ensureOrderIndexes(): Promise<void> {
  const orders =
    database.collection<OrderDocument>('orders');

  // Unique public Order number.
  await orders.createIndex(
    {
      orderNumber: 1,
    },
    {
      unique: true,
      name: 'unique_order_number',
    },
  );

  // Prevent duplicate requests using the same key.
  await orders.createIndex(
    {
      'buyer.userId': 1,
      idempotencyKey: 1,
    },
    {
      unique: true,
      name: 'unique_buyer_idempotency_key',
    },
  );

  // Only one active pending Order for the same Buyer and Cart.
  await orders.createIndex(
    {
      'buyer.userId': 1,
      cartFingerprint: 1,
    },
    {
      unique: true,
      name: 'unique_buyer_pending_cart',
      partialFilterExpression: {
        orderStatus: 'pending_payment',
      },
    },
  );

  // Buyer Order History.
  await orders.createIndex(
    {
      'buyer.userId': 1,
      createdAt: -1,
    },
    {
      name: 'buyer_order_history',
    },
  );

  // Seller Order History.
  await orders.createIndex(
    {
      'items.seller.sellerId': 1,
      createdAt: -1,
    },
    {
      name: 'seller_order_history',
    },
  );

  // Paid Seller Sales and Dashboard Aggregations.
  await orders.createIndex(
    {
      paymentStatus: 1,
      'items.seller.sellerId': 1,
      'payment.paidAt': -1,
    },
    {
      name: 'seller_paid_sales',
    },
  );

  // Paid Product Sales and Public Marketplace Popular Sorting.
  await orders.createIndex(
    {
      paymentStatus: 1,
      'items.productId': 1,
    },
    {
      name: 'paid_product_sales',
    },
  );

  // Admin Order Management.
  await orders.createIndex(
    {
      orderStatus: 1,
      createdAt: -1,
    },
    {
      name: 'admin_order_status',
    },
  );

  // Payment monitoring.
  await orders.createIndex(
    {
      paymentStatus: 1,
      createdAt: -1,
    },
    {
      name: 'order_payment_status',
    },
  );

  // Find expired pending Orders efficiently.
  await orders.createIndex(
    {
      orderStatus: 1,
      expiresAt: 1,
    },
    {
      name: 'pending_order_expiration',
      partialFilterExpression: {
        orderStatus: 'pending_payment',
      },
    },
  );

  console.log(
    'Order database indexes initialized successfully.',
  );
}
