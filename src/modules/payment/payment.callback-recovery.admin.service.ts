import { ObjectId } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type { PaymentReviewAuditDocument } from './payment.review-audit.types.js';

import {
  validateGatewayTransaction,
  type GatewayValidationResponse,
} from './payment.gateway.service.js';

const paymentAttempts =
  database.collection<PaymentAttemptDocument>('paymentAttempts');

const orders =
  database.collection<OrderDocument>('orders');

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

export class PaymentCallbackRecoveryAdminServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentCallbackRecoveryAdminServiceError';
  }
}

interface RecoveryInput {
  attemptId: string;
  adminId: string;
  validationId: string;
  note: string;
}

function getObjectId(value: string, label: string): ObjectId {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      400,
      `Invalid ${label}.`,
    );
  }

  return new ObjectId(value);
}

function getAdminId(value: string): string {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      401,
      'An authenticated Admin is required.',
    );
  }

  return new ObjectId(value).toHexString();
}

function getString(value: unknown): string | null {
  return typeof value === 'string' && value.trim()
    ? value.trim()
    : null;
}

function getRiskLevel(value: unknown): 0 | 1 | null {
  if (value === 0 || value === '0') {
    return 0;
  }

  if (value === 1 || value === '1') {
    return 1;
  }

  return null;
}

function moneyToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function isRecoverableState(
  attempt: PaymentAttemptDocument,
  order: OrderDocument,
): boolean {
  return (
    (attempt.status === 'pending' &&
      order.orderStatus === 'pending_payment' &&
      order.paymentStatus === 'pending') ||
    (attempt.status === 'expired' &&
      order.orderStatus === 'expired' &&
      order.paymentStatus === 'expired')
  );
}

function verifyStoredReferences(
  attempt: PaymentAttemptDocument,
  order: OrderDocument,
): void {
  if (order.orderNumber !== attempt.orderNumber) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'The stored Order number does not match the Payment Attempt.',
    );
  }

  if (
    !Number.isFinite(order.total) ||
    order.total <= 0 ||
    moneyToCents(order.total) !== moneyToCents(attempt.amount)
  ) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'The stored Order amount does not match the Payment Attempt.',
    );
  }

  if (order.currency !== attempt.currency) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'The stored Order currency does not match the Payment Attempt.',
    );
  }

  if (order.buyer.userId !== attempt.buyerId) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'The stored Buyer reference does not match the Payment Attempt.',
    );
  }
}

// The Validation ID is only a lookup key.
// Payment is accepted only after an authoritative server-side
// SSLCOMMERZ Validation API response matches every stored reference.
function verifyGatewayValidation(
  attempt: PaymentAttemptDocument,
  validationId: string,
  validation: GatewayValidationResponse,
): {
  status: 'VALID' | 'VALIDATED';
  validationId: string;
  bankTransactionId: string;
  riskLevel: 0 | 1;
} {
  const apiConnect = getString(validation.APIConnect)?.toUpperCase();

  const status = getString(validation.status)?.toUpperCase();

  const returnedValidationId = getString(validation.val_id);

  const transactionId = getString(validation.tran_id);

  const bankTransactionId = getString(validation.bank_tran_id);

  const currency = getString(validation.currency_type);

  const amountValue =
    typeof validation.currency_amount === 'string' ||
    typeof validation.currency_amount === 'number'
      ? Number(validation.currency_amount)
      : Number.NaN;

  const riskLevel = getRiskLevel(validation.risk_level);

  const mismatchReasons: string[] = [];

  if (apiConnect !== 'DONE') {
    mismatchReasons.push('SSLCOMMERZ API connection was not confirmed.');
  }

  if (status !== 'VALID' && status !== 'VALIDATED') {
    mismatchReasons.push(
      `Gateway transaction is not successful. Returned status: ${status ?? 'UNKNOWN'}.`,
    );
  }

  if (returnedValidationId !== validationId) {
    mismatchReasons.push('Gateway Validation ID does not match the supplied Validation ID.');
  }

  if (transactionId !== attempt.transactionId) {
    mismatchReasons.push('Gateway Transaction ID does not match the stored Payment Attempt.');
  }

  if (
    !Number.isFinite(amountValue) ||
    moneyToCents(amountValue) !== moneyToCents(attempt.amount)
  ) {
    mismatchReasons.push('Gateway Payment amount does not match the stored Order amount.');
  }

  if (currency !== attempt.currency) {
    mismatchReasons.push('Gateway currency does not match the stored Order currency.');
  }

  if (getString(validation.value_a) !== attempt.orderId.toHexString()) {
    mismatchReasons.push('Gateway Order reference does not match.');
  }

  if (getString(validation.value_b) !== attempt._id.toHexString()) {
    mismatchReasons.push('Gateway Payment Attempt reference does not match.');
  }

  if (getString(validation.value_c) !== attempt.buyerId) {
    mismatchReasons.push('Gateway Buyer reference does not match.');
  }

  if (!bankTransactionId) {
    mismatchReasons.push('Gateway Bank Transaction ID is missing.');
  }

  if (riskLevel === null) {
    mismatchReasons.push('Gateway returned an unknown Payment risk level.');
  }

  if (mismatchReasons.length > 0) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      `Callback recovery rejected. ${mismatchReasons.join(' ')}`,
    );
  }

  return {
    status: status as 'VALID' | 'VALIDATED',
    validationId: returnedValidationId as string,
    bankTransactionId: bankTransactionId as string,
    riskLevel: riskLevel as 0 | 1,
  };
}

export async function recoverMissingGatewayCallback(
  input: RecoveryInput,
) {
  const attemptObjectId = getObjectId(
    input.attemptId,
    'Payment Attempt identifier',
  );

  const adminId = getAdminId(input.adminId);

  const validationId = input.validationId.trim();

  const note = input.note.trim();

  if (!validationId || validationId.length > 200) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      400,
      'A valid SSLCOMMERZ Validation ID is required.',
    );
  }

  if (note.length < 20 || note.length > 1000) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      400,
      'The administrative recovery note must contain 20 to 1000 characters.',
    );
  }

  const attempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
    provider: 'sslcommerz',
  });

  if (!attempt) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      404,
      'Payment Attempt was not found.',
    );
  }

  if (attempt.status !== 'pending' && attempt.status !== 'expired') {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'Only a Pending or Expired Payment Attempt without a Validation ID can be recovered.',
    );
  }

  if (attempt.validationId) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'This Payment Attempt already has a Validation ID. Use the existing Revalidation workflow.',
    );
  }

  const order = await orders.findOne({
    _id: attempt.orderId,
    'buyer.userId': attempt.buyerId,
  });

  if (!order) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      404,
      'The associated Order was not found.',
    );
  }

  if (!isRecoverableState(attempt, order)) {
    throw new PaymentCallbackRecoveryAdminServiceError(
      409,
      'The associated Order is not in an eligible Pending or Expired state.',
    );
  }

  verifyStoredReferences(attempt, order);

  // Never trust the Merchant Portal text or browser input by itself.
  // Ask SSLCOMMERZ directly using the supplied Validation ID.
  const validation = await validateGatewayTransaction(validationId);

  const verified = verifyGatewayValidation(
    attempt,
    validationId,
    validation,
  );

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attempt._id,
          transactionId: attempt.transactionId,
          provider: 'sslcommerz',
          status: {
            $in: ['pending', 'expired'],
          },
          validationId: null,
        },
        { session },
      );

      if (!currentAttempt) {
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'The Payment Attempt changed during Gateway Validation. Refresh and investigate again.',
        );
      }

      const currentOrder = await orders.findOne(
        {
          _id: currentAttempt.orderId,
          'buyer.userId': currentAttempt.buyerId,
        },
        { session },
      );

      if (!currentOrder || !isRecoverableState(currentAttempt, currentOrder)) {
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'The Order changed during Gateway Validation. No recovery was applied.',
        );
      }

      verifyStoredReferences(currentAttempt, currentOrder);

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
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'Another Payment Attempt has already paid this Order. Manual reconciliation is required.',
        );
      }

      // Do not recover one transaction while another
      // potentially successful Gateway Attempt for this Order
      // remains unresolved.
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
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'Another Payment Attempt for this Order is unresolved. Reconcile it before recovering this Callback.',
        );
      }

      const now = new Date();

      const attemptUpdate = await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,
          transactionId: currentAttempt.transactionId,
          status: {
            $in: ['pending', 'expired'],
          },
          validationId: null,
        },
        {
          $set: {
            status: 'review_required',
            validationId: verified.validationId,
            bankTransactionId: verified.bankTransactionId,
            gatewayStatus: verified.status,
            riskLevel: verified.riskLevel,
            failureReason:
              'SSLCOMMERZ confirmed a successful transaction, but the browser Callback/IPN was not received by PixelMart. Administrative Fulfillment is required.',
            updatedAt: now,
          },
        },
        { session },
      );

      if (attemptUpdate.modifiedCount !== 1) {
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'The Payment Attempt could not be moved into administrative review.',
        );
      }

      const orderUpdate = await orders.updateOne(
        {
          _id: currentOrder._id,
          'buyer.userId': currentAttempt.buyerId,
          orderStatus: currentOrder.orderStatus,
          paymentStatus: currentOrder.paymentStatus,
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
        throw new PaymentCallbackRecoveryAdminServiceError(
          409,
          'The Order could not be moved into administrative review.',
        );
      }

      const audit: PaymentReviewAuditDocument = {
        _id: new ObjectId(),
        attemptId: currentAttempt._id,
        orderId: currentOrder._id,
        transactionId: currentAttempt.transactionId,
        adminId,
        action: 'gateway_callback_recovered',
        note,
        gatewayStatus: verified.status,
        validationId: verified.validationId,
        riskLevel: verified.riskLevel,
        refundReferenceId: null,
        refundTransactionId: null,
        createdAt: now,
      };

      await paymentReviewAudits.insertOne(audit, { session });

      return {
        attemptId: currentAttempt._id.toHexString(),
        orderId: currentOrder._id.toHexString(),
        orderNumber: currentOrder.orderNumber,
        transactionId: currentAttempt.transactionId,
        orderStatus: currentOrder.orderStatus,
        paymentStatus: 'review_required' as const,
        attemptStatus: 'review_required' as const,
        gatewayStatus: verified.status,
        validationId: verified.validationId,
        bankTransactionId: verified.bankTransactionId,
        riskLevel: verified.riskLevel,
        auditId: audit._id.toHexString(),
      };
    }, TRANSACTION_OPTIONS);

    if (!result) {
      throw new PaymentCallbackRecoveryAdminServiceError(
        500,
        'Callback recovery returned no result.',
      );
    }

    return result;
  } finally {
    await session.endSession();
  }
}
