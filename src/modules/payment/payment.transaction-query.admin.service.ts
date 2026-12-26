import { ObjectId } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import { queryGatewayTransaction } from './payment.transaction-query.service.js';

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const orders = database.collection<OrderDocument>('orders');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export class PaymentTransactionQueryAdminServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentTransactionQueryAdminServiceError';
  }
}

// Query only Expired Payment Attempts.
// This operation never changes Payment, Order or Cart data.
export async function queryExpiredPaymentAttemptGateway(attemptId: string) {
  if (typeof attemptId !== 'string' || !OBJECT_ID_PATTERN.test(attemptId)) {
    throw new PaymentTransactionQueryAdminServiceError(400, 'Invalid Payment Attempt identifier.');
  }

  const attemptObjectId = new ObjectId(attemptId);

  const attempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
  });

  if (!attempt) {
    throw new PaymentTransactionQueryAdminServiceError(404, 'Payment Attempt was not found.');
  }

  // Load the associated Order independently.
  // A missing Order must never cause automatic reconciliation.
  const order = await orders.findOne({
    _id: attempt.orderId,
    'buyer.userId': attempt.buyerId,
  });

  const isExpiredAttempt = attempt.status === 'expired';

  const isFailedAttemptOnHold =
    attempt.status === 'failed' &&
    order?.orderStatus === 'expired' &&
    order.paymentStatus === 'review_required';

  if (!isExpiredAttempt && !isFailedAttemptOnHold) {
    throw new PaymentTransactionQueryAdminServiceError(
      409,
      'Gateway Status Query is available only for Expired Attempts or Failed Attempts whose Order remains on Payment Review Hold.',
    );
  }

  // This is a read-only Gateway request.
  // No local Payment, Order, Cart or Audit records are changed.
  const gateway = await queryGatewayTransaction(attempt);

  let recommendedNextStep:
    | 'gateway_transaction_not_found'
    | 'manual_reconciliation_required'
    | 'gateway_validation_required'
    | 'wait_for_gateway'
    | 'gateway_reports_failure';

  if (!order) {
    recommendedNextStep = 'manual_reconciliation_required';
  } else if (gateway.ambiguous) {
    recommendedNextStep = 'manual_reconciliation_required';
  } else if (!gateway.found) {
    // Not found is not proof that the Buyer did not pay.
    // Never automatically mark this Attempt as failed.
    recommendedNextStep = 'gateway_transaction_not_found';
  } else if (!gateway.matches) {
    recommendedNextStep = 'manual_reconciliation_required';
  } else if (
    gateway.status === 'VALID' ||
    gateway.status === 'VALIDATED'
  ) {
    recommendedNextStep = 'gateway_validation_required';
  } else if (gateway.status === 'PENDING') {
    recommendedNextStep = 'wait_for_gateway';
  } else if (gateway.status === 'FAILED') {
    recommendedNextStep = 'gateway_reports_failure';
  } else {
    recommendedNextStep = 'manual_reconciliation_required';
  }

  return {
    attempt: {
      id: attempt._id.toHexString(),

      orderId: attempt.orderId.toHexString(),

      orderNumber: attempt.orderNumber,

      transactionId: attempt.transactionId,

      status: attempt.status,

      amount: attempt.amount,

      currency: attempt.currency,

      sessionKeyAvailable: Boolean(attempt.gatewaySessionKey),

      createdAt: attempt.createdAt,

      expiresAt: attempt.expiresAt,
    },

    order: order
      ? {
          id: order._id.toHexString(),

          orderNumber: order.orderNumber,

          orderStatus: order.orderStatus,

          paymentStatus: order.paymentStatus,

          total: order.total,

          currency: order.currency,
        }
      : null,

    gateway,

    recommendedNextStep,

    readOnly: true,

    message:
      'Gateway Status was queried successfully. No local Payment, Order or Cart status was changed.',
  };
}
