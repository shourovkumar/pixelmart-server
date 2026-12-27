import { randomBytes } from 'node:crypto';

import { ObjectId } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import { validateGatewayTransaction } from './payment.gateway.service.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type {
  PaymentReviewAuditAction,
  PaymentReviewAuditDocument,
} from './payment.review-audit.types.js';

import type { PaymentRefundDocument, PaymentRefundStatus } from './payment.refund.types.js';

import {
  getRefundGatewayText,
  initiateGatewayRefund,
  queryGatewayRefundStatus,
  type RefundGatewayResponse,
} from './payment.refund.gateway.service.js';

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const orders = database.collection<OrderDocument>('orders');

const paymentRefunds = database.collection<PaymentRefundDocument>('paymentRefunds');

const paymentReviewAudits = database.collection<PaymentReviewAuditDocument>('paymentReviewAudits');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const RESERVED_REFUND_STATUSES: PaymentRefundStatus[] = [
  'initiating',
  'processing',
  'needs_review',
  'refunded',
];

const TRANSACTION_OPTIONS = {
  readPreference: 'primary' as const,
  readConcern: {
    level: 'snapshot' as const,
  },
  writeConcern: {
    w: 'majority' as const,
  },
};

export class PaymentRefundAdminServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentRefundAdminServiceError';
  }
}

function getObjectId(value: string, label: string): ObjectId {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new PaymentRefundAdminServiceError(400, `Invalid ${label}.`);
  }

  return new ObjectId(value);
}

function getAdminId(value: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PaymentRefundAdminServiceError(403, 'Authenticated Admin is required.');
  }

  return value.trim();
}

function moneyToCents(value: number): number {
  return Math.round(value * 100);
}

// SSLCOMMERZ Refund Status Mapping.
//
// Both "refunded" and "cancelled" mean the Refund
// has been successfully proceeded according to the
// official SSLCOMMERZ Refund Status documentation.
//
// "processing" means the Refund is still processing.
//
// Unknown statuses must remain under manual review.
function getRefundStatus(value: unknown): PaymentRefundStatus {
  const status = getRefundGatewayText(value)?.toLowerCase();

  if (status === 'refunded' || status === 'cancelled') {
    return 'refunded';
  }

  if (status === 'processing') {
    return 'processing';
  }

  return 'needs_review';
}

function createRefundAudit(
  attempt: PaymentAttemptDocument,
  refund: PaymentRefundDocument,
  adminId: string,
  action: PaymentReviewAuditAction,
  note: string,
  gatewayStatus: string | null,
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
    validationId: attempt.validationId,
    riskLevel: attempt.riskLevel,
    refundReferenceId: refund.refundReferenceId,
    refundTransactionId: refund.refundTransactionId,
    createdAt: now,
  };
}

function serializeRefund(refund: PaymentRefundDocument) {
  return {
    id: refund._id.toHexString(),
    attemptId: refund.attemptId.toHexString(),
    orderId: refund.orderId.toHexString(),
    originalTransactionId: refund.originalTransactionId,
    bankTransactionId: refund.bankTransactionId,
    refundTransactionId: refund.refundTransactionId,
    refundReferenceId: refund.refundReferenceId,
    amount: refund.amount,
    currency: refund.currency,
    reason: refund.reason,
    status: refund.status,
    gatewayStatus: refund.gatewayStatus,
    errorReason: refund.errorReason,
    initiatedBy: refund.initiatedBy,
    createdAt: refund.createdAt,
    updatedAt: refund.updatedAt,
    initiatedAt: refund.initiatedAt,
    completedAt: refund.completedAt,
  };
}

function validateOriginalGatewayPayment(
  attempt: PaymentAttemptDocument,
  response: Awaited<ReturnType<typeof validateGatewayTransaction>>,
): void {
  const amount = Number(response.currency_amount);

  const valid =
    response.APIConnect === 'DONE' &&
    (response.status === 'VALID' || response.status === 'VALIDATED') &&
    response.tran_id === attempt.transactionId &&
    response.val_id === attempt.validationId &&
    response.bank_tran_id === attempt.bankTransactionId &&
    response.currency_type === attempt.currency &&
    Number.isFinite(amount) &&
    moneyToCents(amount) === moneyToCents(attempt.amount) &&
    response.value_a === attempt.orderId.toHexString() &&
    response.value_b === attempt._id.toHexString() &&
    response.value_c === attempt.buyerId;

  if (!valid) {
    throw new PaymentRefundAdminServiceError(
      409,
      'Original Gateway Payment could not be independently verified. Refund initiation is blocked.',
    );
  }
}

function validateRefundGatewayIdentity(
  refund: PaymentRefundDocument,
  response: RefundGatewayResponse,
): void {
  const transactionId =
    getRefundGatewayText(response.tran_id) ?? getRefundGatewayText(response.trans_id);

  if (
    response.APIConnect !== 'DONE' ||
    getRefundGatewayText(response.refund_ref_id) !== refund.refundReferenceId ||
    getRefundGatewayText(response.bank_tran_id) !== refund.bankTransactionId ||
    transactionId !== refund.originalTransactionId
  ) {
    throw new PaymentRefundAdminServiceError(
      502,
      'Refund Status response identity did not match the stored Refund and original Payment.',
    );
  }
}

// Initiate a Partial or Full Refund.
// The amount is reserved transactionally before calling SSLCOMMERZ.
export async function initiatePaymentRefund(
  attemptId: string,
  adminId: string,
  idempotencyKey: string,
  amount: number,
  reason: string,
) {
  const attemptObjectId = getObjectId(attemptId, 'Payment Attempt identifier');

  const normalizedAdminId = getAdminId(adminId);

  const normalizedIdempotencyKey =
    typeof idempotencyKey === 'string' ? idempotencyKey.trim().toLowerCase() : '';

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      normalizedIdempotencyKey,
    )
  ) {
    throw new PaymentRefundAdminServiceError(400, 'A valid Refund Idempotency Key is required.');
  }

  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8
  ) {
    throw new PaymentRefundAdminServiceError(
      400,
      'Refund amount must be greater than zero and contain at most two decimal places.',
    );
  }

  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';

  if (normalizedReason.length < 20 || normalizedReason.length > 255) {
    throw new PaymentRefundAdminServiceError(
      400,
      'Refund reason must contain between 20 and 255 characters.',
    );
  }

  const attempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
    provider: 'sslcommerz',
  });

  if (!attempt) {
    throw new PaymentRefundAdminServiceError(404, 'Payment Attempt was not found.');
  }

  const existingRefund = await paymentRefunds.findOne({
    attemptId: attempt._id,
    idempotencyKey: normalizedIdempotencyKey,
  });

  if (existingRefund) {
    if (
      moneyToCents(existingRefund.amount) !== moneyToCents(amount) ||
      existingRefund.reason !== normalizedReason ||
      existingRefund.originalTransactionId !== attempt.transactionId
    ) {
      throw new PaymentRefundAdminServiceError(
        409,
        'This Refund Idempotency Key was already used with different Refund details.',
      );
    }

    return serializeRefund(existingRefund);
  }

  if (attempt.status !== 'paid' || !attempt.validationId || !attempt.bankTransactionId) {
    throw new PaymentRefundAdminServiceError(
      409,
      'Only a verified Paid transaction with a Bank Transaction ID can be refunded.',
    );
  }

  const order = await orders.findOne({
    _id: attempt.orderId,
    'buyer.userId': attempt.buyerId,
  });

  if (
    !order ||
    order.paymentStatus !== 'paid' ||
    order.payment.transactionId !== attempt.transactionId ||
    order.payment.provider !== 'sslcommerz'
  ) {
    throw new PaymentRefundAdminServiceError(
      409,
      'The associated Order is not in the expected Paid state for this transaction.',
    );
  }

  if (
    moneyToCents(order.total) !== moneyToCents(attempt.amount) ||
    order.currency !== attempt.currency
  ) {
    throw new PaymentRefundAdminServiceError(
      409,
      'Order and Payment amounts do not match. Refund is blocked.',
    );
  }

  // Verify the original successful payment again before refunding.
  const originalValidation = await validateGatewayTransaction(attempt.validationId);

  validateOriginalGatewayPayment(attempt, originalValidation);

  const refundObjectId = new ObjectId();

  // PMR + 24 hex characters = 27 characters (within 30-character limit).
  const refundTransactionId = `PMR${randomBytes(12).toString('hex')}`;

  const now = new Date();

  const refundDocument: PaymentRefundDocument = {
    _id: refundObjectId,
    attemptId: attempt._id,
    orderId: attempt.orderId,
    buyerId: attempt.buyerId,
    originalTransactionId: attempt.transactionId,
    bankTransactionId: attempt.bankTransactionId,
    refundTransactionId,
    idempotencyKey: normalizedIdempotencyKey,
    refundReferenceId: null,
    amount: Number(amount.toFixed(2)),
    currency: attempt.currency,
    reason: normalizedReason,
    status: 'initiating',
    gatewayStatus: null,
    errorReason: null,
    initiatedBy: normalizedAdminId,
    activeAttemptId: attempt._id,
    createdAt: now,
    updatedAt: now,
    initiatedAt: null,
    completedAt: null,
  };

  const session = mongoClient.startSession();

  try {
    await session.withTransaction(async () => {
      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attempt._id,
          transactionId: attempt.transactionId,
          status: 'paid',
        },
        { session },
      );

      const currentOrder = await orders.findOne(
        {
          _id: attempt.orderId,
          'buyer.userId': attempt.buyerId,
          paymentStatus: 'paid',
          'payment.transactionId': attempt.transactionId,
        },
        { session },
      );

      if (!currentAttempt || !currentOrder) {
        throw new PaymentRefundAdminServiceError(
          409,
          'Payment or Order state changed during Refund preparation.',
        );
      }

      const activeRefund = await paymentRefunds.findOne(
        {
          attemptId: attempt._id,
          activeAttemptId: attempt._id,
        },
        { session },
      );

      if (activeRefund) {
        throw new PaymentRefundAdminServiceError(
          409,
          'Another Refund request for this Payment is currently being initiated.',
        );
      }

      const existingRefunds = await paymentRefunds
        .find(
          {
            attemptId: attempt._id,
            status: {
              $in: RESERVED_REFUND_STATUSES,
            },
          },
          {
            session,
            projection: {
              amount: 1,
            },
          },
        )
        .toArray();

      let reservedCents = 0;

      for (const existing of existingRefunds) {
        reservedCents += moneyToCents(existing.amount);
      }

      const remainingCents = moneyToCents(currentAttempt.amount) - reservedCents;

      if (moneyToCents(amount) > remainingCents) {
        throw new PaymentRefundAdminServiceError(
          409,
          `Refund exceeds the remaining refundable balance of ${(Math.max(remainingCents, 0) / 100).toFixed(2)} ${currentAttempt.currency}.`,
        );
      }

      await paymentRefunds.insertOne(refundDocument, { session });
    }, TRANSACTION_OPTIONS);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
      const duplicateRefund = await paymentRefunds.findOne({
        attemptId: attempt._id,
        idempotencyKey: normalizedIdempotencyKey,
      });

      if (duplicateRefund) {
        if (
          moneyToCents(duplicateRefund.amount) !== moneyToCents(amount) ||
          duplicateRefund.reason !== normalizedReason ||
          duplicateRefund.originalTransactionId !== attempt.transactionId
        ) {
          throw new PaymentRefundAdminServiceError(
            409,
            'This Refund Idempotency Key was already used with different Refund details.',
          );
        }

        return serializeRefund(duplicateRefund);
      }

      throw new PaymentRefundAdminServiceError(
        409,
        'Another Refund is already being initiated for this Payment.',
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }

  // Never retry an ambiguous external request with a new refund ID.
  // Preserve the reserved amount for manual reconciliation if uncertain.
  let nextStatus: PaymentRefundStatus = 'needs_review';
  let gatewayStatus: string | null = null;
  let refundReferenceId: string | null = null;
  let errorReason: string | null = null;

  try {
    const response = await initiateGatewayRefund({
      bankTransactionId: attempt.bankTransactionId,
      refundTransactionId,
      amount,
      reason: normalizedReason,
      orderReference: order._id.toHexString(),
    });

    gatewayStatus = getRefundGatewayText(response.status);

    const responseTransactionId =
      getRefundGatewayText(response.trans_id) ?? getRefundGatewayText(response.tran_id);

    const identityMatches =
      response.APIConnect === 'DONE' &&
      getRefundGatewayText(response.bank_tran_id) === attempt.bankTransactionId &&
      responseTransactionId === attempt.transactionId;

    if (!identityMatches) {
      nextStatus = 'needs_review';

      errorReason =
        getRefundGatewayText(response.errorReason) ??
        'Gateway Refund response identity could not be verified. Reserved amount requires reconciliation.';
    } else if (gatewayStatus === 'failed') {
      nextStatus = 'failed';

      errorReason =
        getRefundGatewayText(response.errorReason) ?? 'SSLCOMMERZ rejected the Refund initiation.';
    } else if (
      (gatewayStatus === 'success' || gatewayStatus === 'processing') &&
      getRefundGatewayText(response.refund_ref_id)
    ) {
      nextStatus = 'processing';

      refundReferenceId = getRefundGatewayText(response.refund_ref_id);
    } else {
      nextStatus = 'needs_review';

      errorReason =
        getRefundGatewayText(response.errorReason) ??
        'Refund response was incomplete or its status was not recognized.';
    }
  } catch (error) {
    nextStatus = 'needs_review';

    errorReason =
      error instanceof Error
        ? error.message
        : 'Refund initiation outcome is uncertain. Manual reconciliation is required.';
  }

  const finalizedAt = new Date();

  const finalizeSession = mongoClient.startSession();

  try {
    await finalizeSession.withTransaction(async () => {
      const currentRefund = await paymentRefunds.findOne(
        {
          _id: refundObjectId,
          status: 'initiating',
        },
        { session: finalizeSession },
      );

      if (!currentRefund) {
        throw new PaymentRefundAdminServiceError(
          409,
          'Refund record changed while the Gateway request was being processed.',
        );
      }

      const updateResult = await paymentRefunds.updateOne(
        {
          _id: refundObjectId,
          status: 'initiating',
        },
        {
          $set: {
            status: nextStatus,
            gatewayStatus,
            refundReferenceId,
            errorReason,
            activeAttemptId: null,
            initiatedAt: nextStatus === 'processing' ? finalizedAt : null,
            updatedAt: finalizedAt,
          },
        },
        { session: finalizeSession },
      );

      if (updateResult.modifiedCount !== 1) {
        throw new PaymentRefundAdminServiceError(
          409,
          'Refund initiation result could not be recorded.',
        );
      }

      const updatedRefund = {
        ...currentRefund,
        status: nextStatus,
        gatewayStatus,
        refundReferenceId,
        errorReason,
        activeAttemptId: null,
        initiatedAt: nextStatus === 'processing' ? finalizedAt : null,
        updatedAt: finalizedAt,
      };

      const audit = createRefundAudit(
        attempt,
        updatedRefund,
        normalizedAdminId,
        nextStatus === 'failed' ? 'refund_failed' : 'refund_initiated',
        nextStatus === 'needs_review'
          ? `Refund initiation outcome requires manual reconciliation. ${errorReason ?? ''}`
          : `Refund request ${nextStatus}. ${normalizedReason}`,
        gatewayStatus,
        finalizedAt,
      );

      await paymentReviewAudits.insertOne(audit, {
        session: finalizeSession,
      });
    }, TRANSACTION_OPTIONS);
  } finally {
    await finalizeSession.endSession();
  }

  const savedRefund = await paymentRefunds.findOne({
    _id: refundObjectId,
  });

  if (!savedRefund) {
    throw new PaymentRefundAdminServiceError(
      500,
      'Refund was submitted but its local record could not be retrieved.',
    );
  }

  return serializeRefund(savedRefund);
}

// Query the authoritative Gateway Refund Status.
// Only a confirmed successful Refund marks the Refund complete.
export async function checkPaymentRefundStatus(
  attemptId: string,
  refundId: string,
  adminId: string,
) {
  const attemptObjectId = getObjectId(attemptId, 'Payment Attempt identifier');

  const refundObjectId = getObjectId(refundId, 'Refund identifier');

  const normalizedAdminId = getAdminId(adminId);

  const refund = await paymentRefunds.findOne({
    _id: refundObjectId,
    attemptId: attemptObjectId,
  });

  if (!refund) {
    throw new PaymentRefundAdminServiceError(404, 'Refund record was not found.');
  }

  if (!refund.refundReferenceId) {
    throw new PaymentRefundAdminServiceError(
      409,
      'This Refund has no Gateway Refund Reference ID. Manual reconciliation is required.',
    );
  }

  if (refund.status === 'failed') {
    throw new PaymentRefundAdminServiceError(
      409,
      'This Refund initiation failed. A new Refund request requires a separate review.',
    );
  }

  const gatewayResponse = await queryGatewayRefundStatus(refund.refundReferenceId);

  if (gatewayResponse.APIConnect !== 'DONE') {
    throw new PaymentRefundAdminServiceError(
      502,
      'SSLCOMMERZ Refund Status API authentication or connection failed.',
    );
  }

  validateRefundGatewayIdentity(refund, gatewayResponse);

  const nextStatus = getRefundStatus(gatewayResponse.status);

  const gatewayStatus = getRefundGatewayText(gatewayResponse.status);

  const now = new Date();

  const session = mongoClient.startSession();

  let result: {
    refund: ReturnType<typeof serializeRefund>;
    totalRefunded: number;
    remainingRefundable: number;
    fullyRefunded: boolean;
  } | null = null;

  try {
    result = await session.withTransaction(async () => {
      const currentRefund = await paymentRefunds.findOne(
        {
          _id: refund._id,
          attemptId: attemptObjectId,
        },
        { session },
      );

      const attempt = await paymentAttempts.findOne(
        {
          _id: attemptObjectId,
          transactionId: refund.originalTransactionId,
        },
        { session },
      );

      const order = await orders.findOne(
        {
          _id: refund.orderId,
          'buyer.userId': refund.buyerId,
          'payment.transactionId': refund.originalTransactionId,
        },
        { session },
      );

      if (!currentRefund || !attempt || !order) {
        throw new PaymentRefundAdminServiceError(
          409,
          'The Refund, Payment or Order could not be reconciled.',
        );
      }

      if (currentRefund.status === 'refunded' && nextStatus !== 'refunded') {
        throw new PaymentRefundAdminServiceError(
          409,
          'Gateway returned a status that conflicts with a previously confirmed Refund.',
        );
      }

      const completedAt =
        nextStatus === 'refunded'
          ? getRefundGatewayText(gatewayResponse.refunded_on)
            ? new Date(String(gatewayResponse.refunded_on))
            : now
          : currentRefund.completedAt;

      const updateResult = await paymentRefunds.updateOne(
        {
          _id: currentRefund._id,
          status: currentRefund.status,
        },
        {
          $set: {
            status: nextStatus,
            gatewayStatus,
            errorReason:
              nextStatus === 'needs_review'
                ? (getRefundGatewayText(gatewayResponse.errorReason) ??
                  'Gateway returned an ambiguous Refund status. Manual reconciliation is required.')
                : null,
            completedAt,
            updatedAt: now,
          },
        },
        { session },
      );

      if (updateResult.modifiedCount !== 1 && currentRefund.status !== nextStatus) {
        throw new PaymentRefundAdminServiceError(
          409,
          'Refund status changed during reconciliation.',
        );
      }

      const updatedRefund: PaymentRefundDocument = {
        ...currentRefund,
        status: nextStatus,
        gatewayStatus,
        errorReason:
          nextStatus === 'needs_review'
            ? (getRefundGatewayText(gatewayResponse.errorReason) ??
              'Gateway returned an ambiguous Refund status. Manual reconciliation is required.')
            : null,
        completedAt,
        updatedAt: now,
      };

      const audit = createRefundAudit(
        attempt,
        updatedRefund,
        normalizedAdminId,
        'refund_status_checked',
        `SSLCOMMERZ Refund Status checked: ${gatewayStatus ?? 'Unknown'}.`,
        gatewayStatus,
        now,
      );

      await paymentReviewAudits.insertOne(audit, {
        session,
      });

      if (nextStatus === 'refunded' && currentRefund.status !== 'refunded') {
        const completionAudit = createRefundAudit(
          attempt,
          updatedRefund,
          normalizedAdminId,
          'refund_completed',
          `SSLCOMMERZ confirmed Refund ${refund.refundTransactionId} as refunded.`,
          gatewayStatus,
          now,
        );

        await paymentReviewAudits.insertOne(completionAudit, { session });
      }

      const confirmedRefunds = await paymentRefunds
        .find(
          {
            attemptId: attempt._id,
            status: 'refunded',
          },
          {
            session,
            projection: {
              amount: 1,
            },
          },
        )
        .toArray();

      let totalRefundedCents = 0;

      for (const item of confirmedRefunds) {
        totalRefundedCents += moneyToCents(item.amount);
      }

      const totalRefunded = totalRefundedCents / 100;

      const remainingCents = Math.max(moneyToCents(attempt.amount) - totalRefundedCents, 0);

      const fullyRefunded = totalRefundedCents >= moneyToCents(attempt.amount);

      if (fullyRefunded) {
        if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded') {
          throw new PaymentRefundAdminServiceError(
            409,
            'The Order is not in a Paid or already Refunded state.',
          );
        }

        if (attempt.status !== 'paid' && attempt.status !== 'refunded') {
          throw new PaymentRefundAdminServiceError(
            409,
            'The original Payment Attempt is not eligible for full Refund reconciliation.',
          );
        }

        if (order.paymentStatus !== 'refunded') {
          const orderUpdate = await orders.updateOne(
            {
              _id: order._id,
              'buyer.userId': attempt.buyerId,
              paymentStatus: 'paid',
              'payment.transactionId': attempt.transactionId,
            },
            {
              $set: {
                paymentStatus: 'refunded',
                orderStatus: 'refunded',
                updatedAt: now,
              },
            },
            { session },
          );

          if (orderUpdate.modifiedCount !== 1) {
            throw new PaymentRefundAdminServiceError(
              409,
              'The Order could not be marked as Refunded.',
            );
          }
        }

        if (attempt.status !== 'refunded') {
          const attemptUpdate = await paymentAttempts.updateOne(
            {
              _id: attempt._id,
              transactionId: attempt.transactionId,
              status: 'paid',
            },
            {
              $set: {
                status: 'refunded',
                updatedAt: now,
              },
            },
            { session },
          );

          if (attemptUpdate.modifiedCount !== 1) {
            throw new PaymentRefundAdminServiceError(
              409,
              'The Payment Attempt could not be marked as Refunded.',
            );
          }
        }
      }

      return {
        refund: serializeRefund(updatedRefund),
        totalRefunded,
        remainingRefundable: remainingCents / 100,
        fullyRefunded,
      };
    }, TRANSACTION_OPTIONS);
  } finally {
    await session.endSession();
  }

  if (!result) {
    throw new PaymentRefundAdminServiceError(500, 'Unable to reconcile the Gateway Refund Status.');
  }

  return result;
}

export async function listPaymentRefunds(attemptId: string) {
  const attemptObjectId = getObjectId(attemptId, 'Payment Attempt identifier');

  const attempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
  });

  if (!attempt) {
    throw new PaymentRefundAdminServiceError(404, 'Payment Attempt was not found.');
  }

  const refunds = await paymentRefunds
    .find({
      attemptId: attemptObjectId,
    })
    .sort({
      createdAt: -1,
    })
    .toArray();

  let totalRefundedCents = 0;
  let reservedCents = 0;

  for (const refund of refunds) {
    if (refund.status === 'refunded') {
      totalRefundedCents += moneyToCents(refund.amount);
    }

    if (RESERVED_REFUND_STATUSES.includes(refund.status)) {
      reservedCents += moneyToCents(refund.amount);
    }
  }

  return {
    items: refunds.map(serializeRefund),
    currency: attempt.currency,
    originalAmount: attempt.amount,
    totalRefunded: totalRefundedCents / 100,
    reservedAmount: reservedCents / 100,
    remainingRefundable: Math.max(moneyToCents(attempt.amount) - reservedCents, 0) / 100,
  };
}
