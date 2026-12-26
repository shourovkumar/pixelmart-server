import { ObjectId } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type {
  PaymentReviewAuditAction,
  PaymentReviewAuditDocument,
} from './payment.review-audit.types.js';

import { queryGatewayTransaction } from './payment.transaction-query.service.js';

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const orders = database.collection<OrderDocument>('orders');

const paymentReviewAudits =
  database.collection<PaymentReviewAuditDocument>('paymentReviewAudits');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const TRANSACTION_OPTIONS = {
  readPreference: 'primary' as const,
  readConcern: {
    level: 'snapshot' as const,
  },
  writeConcern: {
    w: 'majority' as const,
  },
};

export class PendingPaymentHoldAdminServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PendingPaymentHoldAdminServiceError';
  }
}

function getAttemptId(value: string): ObjectId {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new PendingPaymentHoldAdminServiceError(
      400,
      'Invalid Payment Attempt identifier.',
    );
  }

  return new ObjectId(value);
}

function validateAdmin(adminId: string): string {
  if (typeof adminId !== 'string' || !adminId.trim()) {
    throw new PendingPaymentHoldAdminServiceError(
      403,
      'An authenticated Admin is required.',
    );
  }

  return adminId.trim();
}

function moneyToCents(value: number): number {
  return Math.round(value * 100);
}

function createHoldAudit(
  attempt: PaymentAttemptDocument,
  adminId: string,
  action: PaymentReviewAuditAction,
  note: string,
  gatewayStatus: string,
  riskLevel: 0 | 1 | null,
  now: Date,
): PaymentReviewAuditDocument {
  return {
    _id: new ObjectId(),
    attemptId: attempt._id,
    orderId: attempt.orderId,
    transactionId: attempt.transactionId,
    adminId,
    action,
    note,
    gatewayStatus,
    validationId: null,
    riskLevel,
    refundReferenceId: null,
    refundTransactionId: null,
    createdAt: now,
  };
}

// Hold an expired Order only after a fresh authoritative
// Gateway query confirms a matching PENDING transaction.
//
// The Payment Attempt remains expired. This is intentional:
// a later successful IPN must enter the existing late-payment
// review flow and must never be silently treated as paid.
export async function holdExpiredPendingPayment(
  attemptId: string,
  adminId: string,
  note: string,
) {
  const attemptObjectId = getAttemptId(attemptId);
  const normalizedAdminId = validateAdmin(adminId);

  const initialAttempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
    provider: 'sslcommerz',
  });

  if (!initialAttempt) {
    throw new PendingPaymentHoldAdminServiceError(
      404,
      'Payment Attempt was not found.',
    );
  }

  if (initialAttempt.status !== 'expired') {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'Only an Expired Payment Attempt can be placed on a Gateway Pending Hold.',
    );
  }

  const initialOrder = await orders.findOne({
    _id: initialAttempt.orderId,
    'buyer.userId': initialAttempt.buyerId,
  });

  if (!initialOrder) {
    throw new PendingPaymentHoldAdminServiceError(
      404,
      'The associated Order was not found.',
    );
  }

  if (
    initialOrder.orderStatus !== 'expired' ||
    initialOrder.paymentStatus !== 'expired'
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'The associated Order is not in the expected Expired state.',
    );
  }

  if (
    !Number.isFinite(initialOrder.total) ||
    moneyToCents(initialOrder.total) !== moneyToCents(initialAttempt.amount) ||
    initialOrder.currency !== initialAttempt.currency
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'The stored Order amount or currency does not match the Payment Attempt.',
    );
  }

  // Never rely on a previously displayed browser result.
  // Query the Gateway again immediately before the Hold.
  const gateway = await queryGatewayTransaction(initialAttempt);

  if (
    !gateway.found ||
    gateway.ambiguous ||
    gateway.status !== 'PENDING' ||
    gateway.matches !== true
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'Hold rejected. SSLCOMMERZ must return one matching PENDING transaction with matching references.',
    );
  }

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attemptObjectId,
          transactionId: initialAttempt.transactionId,
          status: 'expired',
        },
        { session },
      );

      if (!currentAttempt) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Payment Attempt changed during the Gateway check. Refresh and investigate again.',
        );
      }

      const currentOrder = await orders.findOne(
        {
          _id: currentAttempt.orderId,
          'buyer.userId': currentAttempt.buyerId,
          orderStatus: 'expired',
          paymentStatus: 'expired',
        },
        { session },
      );

      if (!currentOrder) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Order changed during the Gateway check. No Hold was applied.',
        );
      }

      if (
        moneyToCents(currentOrder.total) !== moneyToCents(currentAttempt.amount) ||
        currentOrder.currency !== currentAttempt.currency
      ) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'Order amount or currency changed. No Hold was applied.',
        );
      }

      const now = new Date();

      // Keep Order Status = expired.
      // Only set Payment Status to review_required so
      // the existing Buyer Checkout Guards block new Checkout.
      const orderUpdate = await orders.updateOne(
        {
          _id: currentOrder._id,
          'buyer.userId': currentAttempt.buyerId,
          orderStatus: 'expired',
          paymentStatus: 'expired',
        },
        {
          $set: {
            paymentStatus: 'review_required',
            updatedAt: now,
          },
        },
        { session },
      );

      if (orderUpdate.modifiedCount !== 1) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Order could not be placed on Hold.',
        );
      }

      // Record the latest Gateway status without changing
      // the Attempt status or releasing/creating a lock.
      await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,
          transactionId: currentAttempt.transactionId,
          status: 'expired',
        },
        {
          $set: {
            gatewayStatus: 'PENDING',
            updatedAt: now,
          },
        },
        { session },
      );

      const audit = createHoldAudit(
        currentAttempt,
        normalizedAdminId,
        'pending_gateway_hold',
        `Admin placed the expired Order on hold after a matching SSLCOMMERZ PENDING response. ${note}`,
        'PENDING',
        gateway.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(audit, { session });

      return {
        attemptId: currentAttempt._id.toHexString(),
        orderId: currentOrder._id.toHexString(),
        orderNumber: currentOrder.orderNumber,
        orderStatus: 'expired' as const,
        paymentStatus: 'review_required' as const,
        gatewayStatus: 'PENDING' as const,
        auditId: audit._id.toHexString(),
      };
    }, TRANSACTION_OPTIONS);

    if (!result) {
      throw new PendingPaymentHoldAdminServiceError(
        500,
        'Unable to place the Order on Payment Review Hold.',
      );
    }

    return result;
  } finally {
    await session.endSession();
  }
}

// Release a Hold only after a fresh Gateway query confirms
// FAILED and every other Payment Attempt for the Order is resolved.
export async function releaseFailedPendingPaymentHold(
  attemptId: string,
  adminId: string,
  note: string,
) {
  const attemptObjectId = getAttemptId(attemptId);
  const normalizedAdminId = validateAdmin(adminId);

  const initialAttempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
    provider: 'sslcommerz',
  });

  if (!initialAttempt) {
    throw new PendingPaymentHoldAdminServiceError(
      404,
      'Payment Attempt was not found.',
    );
  }

  if (
    initialAttempt.status !== 'expired' &&
    initialAttempt.status !== 'failed'
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'Only an Expired or Gateway-Failed Attempt can release this Hold.',
    );
  }

  const initialOrder = await orders.findOne({
    _id: initialAttempt.orderId,
    'buyer.userId': initialAttempt.buyerId,
  });

  if (
    !initialOrder ||
    initialOrder.orderStatus !== 'expired' ||
    initialOrder.paymentStatus !== 'review_required'
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'The associated Order is not in the expected Expired Review Hold state.',
    );
  }

  const gateway = await queryGatewayTransaction(initialAttempt);

  if (
    !gateway.found ||
    gateway.ambiguous ||
    gateway.status !== 'FAILED' ||
    gateway.matches !== true
  ) {
    throw new PendingPaymentHoldAdminServiceError(
      409,
      'Hold cannot be released. SSLCOMMERZ must confirm one matching FAILED transaction.',
    );
  }

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attemptObjectId,
          transactionId: initialAttempt.transactionId,
          status: {
            $in: ['expired', 'failed'],
          },
        },
        { session },
      );

      const currentOrder = await orders.findOne(
        {
          _id: initialAttempt.orderId,
          'buyer.userId': initialAttempt.buyerId,
          orderStatus: 'expired',
          paymentStatus: 'review_required',
        },
        { session },
      );

      if (!currentAttempt || !currentOrder) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Attempt or Order changed during Gateway reconciliation.',
        );
      }

      // Never release the Buyer while another Payment Attempt
      // for this Order remains potentially unresolved.
      const anotherUnresolvedAttempt = await paymentAttempts.findOne(
        {
          orderId: currentAttempt.orderId,
          _id: {
            $ne: currentAttempt._id,
          },
          $or: [
            {
              status: {
                $in: ['initiating', 'pending', 'expired', 'review_required'],
              },
            },
            {
              activeOrderKey: currentAttempt.orderId.toHexString(),
            },
          ],
        },
        {
          session,
          projection: { _id: 1 },
        },
      );

      if (anotherUnresolvedAttempt) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'Another Payment Attempt for this Order is unresolved. Reconcile it before releasing the Buyer.',
        );
      }

      const anotherPaidAttempt = await paymentAttempts.findOne(
        {
          orderId: currentAttempt.orderId,
          _id: {
            $ne: currentAttempt._id,
          },
          status: 'paid',
        },
        {
          session,
          projection: { _id: 1 },
        },
      );

      if (anotherPaidAttempt) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'Another Payment Attempt has already been paid. Manual reconciliation is required.',
        );
      }

      const now = new Date();

      const attemptUpdate = await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,
          transactionId: currentAttempt.transactionId,
          status: {
            $in: ['expired', 'failed'],
          },
        },
        {
          $set: {
            status: 'failed',
            gatewayStatus: 'FAILED',
            failureReason:
              'SSLCOMMERZ confirmed this transaction as FAILED during administrative Hold release.',
            activeOrderKey: null,
            updatedAt: now,
          },
        },
        { session },
      );

      if (attemptUpdate.modifiedCount !== 1) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Payment Attempt could not be reconciled.',
        );
      }

      // The Order remains Expired. Reset its Payment Status
      // to expired so the Buyer-wide review guard is released.
      const orderUpdate = await orders.updateOne(
        {
          _id: currentOrder._id,
          'buyer.userId': currentAttempt.buyerId,
          orderStatus: 'expired',
          paymentStatus: 'review_required',
        },
        {
          $set: {
            paymentStatus: 'expired',
            updatedAt: now,
          },
        },
        { session },
      );

      if (orderUpdate.modifiedCount !== 1) {
        throw new PendingPaymentHoldAdminServiceError(
          409,
          'The Order Hold could not be safely released.',
        );
      }

      const audit = createHoldAudit(
        currentAttempt,
        normalizedAdminId,
        'pending_gateway_hold_released',
        `Admin released the Payment Hold after SSLCOMMERZ confirmed FAILED. ${note}`,
        'FAILED',
        gateway.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(audit, { session });

      return {
        attemptId: currentAttempt._id.toHexString(),
        orderId: currentOrder._id.toHexString(),
        orderNumber: currentOrder.orderNumber,
        orderStatus: 'expired' as const,
        paymentStatus: 'expired' as const,
        gatewayStatus: 'FAILED' as const,
        auditId: audit._id.toHexString(),
      };
    }, TRANSACTION_OPTIONS);

    if (!result) {
      throw new PendingPaymentHoldAdminServiceError(
        500,
        'Unable to release the Payment Hold.',
      );
    }

    return result;
  } finally {
    await session.endSession();
  }
}
