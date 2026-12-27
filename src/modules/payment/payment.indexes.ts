import { database } from '../../database/mongodb.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type { PaymentReviewAuditDocument } from './payment.review-audit.types.js';

import type { PaymentRefundDocument } from './payment.refund.types.js';

// Initialize Payment Attempt and Audit indexes after MongoDB connects.
export async function ensurePaymentIndexes(): Promise<void> {
  const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

  const paymentReviewAudits =
    database.collection<PaymentReviewAuditDocument>('paymentReviewAudits');

  const paymentRefunds =
    database.collection<PaymentRefundDocument>('paymentRefunds');

  // Every Gateway transaction ID must be unique.
  await paymentAttempts.createIndex(
    {
      transactionId: 1,
    },
    {
      unique: true,
      name: 'unique_payment_transaction_id',
    },
  );

  // Retrieve Payment Attempts belonging to an Order.
  await paymentAttempts.createIndex(
    {
      orderId: 1,
      createdAt: -1,
    },
    {
      name: 'payment_attempts_by_order',
    },
  );

  // Retrieve Payment History belonging to a Buyer.
  await paymentAttempts.createIndex(
    {
      buyerId: 1,
      createdAt: -1,
    },
    {
      name: 'payment_attempts_by_buyer',
    },
  );

  // Prevent more than one active Payment Attempt per Order.
  await paymentAttempts.createIndex(
    {
      activeOrderKey: 1,
    },
    {
      unique: true,
      name: 'unique_active_payment_per_order',
      partialFilterExpression: {
        activeOrderKey: {
          $type: 'string',
        },
      },
    },
  );

  // Admin Payment Review History by Attempt.
  await paymentReviewAudits.createIndex(
    {
      attemptId: 1,
      createdAt: -1,
    },
    {
      name: 'payment_review_audit_by_attempt',
    },
  );

  // Admin Payment Review History by Order.
  await paymentReviewAudits.createIndex(
    {
      orderId: 1,
      createdAt: -1,
    },
    {
      name: 'payment_review_audit_by_order',
    },
  );

  // Admin activity history.
  await paymentReviewAudits.createIndex(
    {
      adminId: 1,
      createdAt: -1,
    },
    {
      name: 'payment_review_audit_by_admin',
    },
  );

  // Refund transaction IDs must be unique and idempotently traceable.
  await paymentRefunds.createIndex(
    { refundTransactionId: 1 },
    {
      unique: true,
      name: 'unique_refund_transaction_id',
    },
  );

  // A retried HTTP request must resolve to the same Refund record.
  await paymentRefunds.createIndex(
    {
      attemptId: 1,
      idempotencyKey: 1,
    },
    {
      unique: true,
      name: 'unique_refund_idempotency_per_attempt',
    },
  );

  // Prevent concurrent Refund initiation for one Payment Attempt.
  await paymentRefunds.createIndex(
    { activeAttemptId: 1 },
    {
      unique: true,
      name: 'unique_active_refund_per_attempt',
      partialFilterExpression: {
        activeAttemptId: {
          $type: 'objectId',
        },
      },
    },
  );

  // Gateway Refund Reference IDs must not be duplicated.
  await paymentRefunds.createIndex(
    { refundReferenceId: 1 },
    {
      unique: true,
      name: 'unique_gateway_refund_reference',
      partialFilterExpression: {
        refundReferenceId: {
          $type: 'string',
        },
      },
    },
  );

  await paymentRefunds.createIndex(
    { attemptId: 1, createdAt: -1 },
    { name: 'payment_refunds_by_attempt' },
  );

  await paymentRefunds.createIndex(
    { orderId: 1, createdAt: -1 },
    { name: 'payment_refunds_by_order' },
  );

  console.log('Payment Attempt, Refund and Audit indexes initialized successfully.');
}
