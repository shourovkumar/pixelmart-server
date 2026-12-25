import { createHash, timingSafeEqual } from 'node:crypto';

import { ObjectId, type ClientSession, type UpdateFilter } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import { env } from '../../config/env.js';

import {
  PaymentGatewayError,
  validateGatewayTransaction,
  type GatewayValidationResponse,
} from './payment.gateway.service.js';

import type { OrderDocument } from '../order/order.types.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type { UserCartDocument } from '../cart/cart.types.js';

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const orders = database.collection<OrderDocument>('orders');

const users = database.collection<UserCartDocument>('user');

type IpnStatus = 'VALID' | 'VALIDATED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNATTEMPTED';

export class PaymentIpnError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentIpnError';
  }
}

const TRANSACTION_OPTIONS = {
  readPreference: 'primary' as const,

  readConcern: {
    level: 'snapshot' as const,
  },

  writeConcern: {
    w: 'majority' as const,
  },
};

function toRecord(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') {
      return null;
    }

    result[key] = entry;
  }

  return result;
}

function timingSafeHexEqual(first: string, second: string): boolean {
  if (!/^[a-f\d]{32}$/i.test(first) || !/^[a-f\d]{32}$/i.test(second)) {
    return false;
  }

  const firstBuffer = Buffer.from(first, 'hex');
  const secondBuffer = Buffer.from(second, 'hex');

  return firstBuffer.length === secondBuffer.length && timingSafeEqual(firstBuffer, secondBuffer);
}

// Verify the SSLCOMMERZ IPN signature before processing it.
function verifyIpnSignature(payload: Record<string, string>): boolean {
  const verifySign = payload.verify_sign;
  const verifyKey = payload.verify_key;

  if (!verifySign || !verifyKey || payload.store_id !== env.SSLCOMMERZ_STORE_ID) {
    return false;
  }

  const keys = verifyKey.split(',');

  if (
    keys.length === 0 ||
    keys.length > 100 ||
    keys.some(key => !/^[a-zA-Z0-9_]+$/.test(key)) ||
    new Set(keys).size !== keys.length
  ) {
    return false;
  }

  const values: Array<[string, string]> = [];

  for (const key of keys) {
    const value = payload[key];

    // Optional fields absent from the POST are excluded.
    if (value !== undefined) {
      values.push([key, value]);
    }
  }

  // SSLCOMMERZ requires the MD5 hash of the Store Password.
  values.push([
    'store_passwd',
    createHash('md5').update(env.SSLCOMMERZ_STORE_PASSWORD).digest('hex'),
  ]);

  // Sort fields before generating the signature.
  values.sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0));

  const hashInput = values.map(([key, value]) => `${key}=${value}`).join('&');

  const expectedSignature = createHash('md5').update(hashInput).digest('hex');

  return timingSafeHexEqual(expectedSignature, verifySign);
}

function moneyToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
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

function getBankTransactionId(validation: GatewayValidationResponse): string | null {
  return typeof validation.bank_tran_id === 'string' ? validation.bank_tran_id : null;
}

// Mark an Attempt and its associated Order for manual review.
// The operation must run inside a MongoDB transaction.
async function markAttemptForReviewInTransaction(
  attempt: PaymentAttemptDocument,
  validation: GatewayValidationResponse,
  reason: string,
  session: ClientSession,
  now: Date,
): Promise<'paid' | 'review_required'> {
  const currentAttempt = await paymentAttempts.findOne(
    {
      _id: attempt._id,
      transactionId: attempt.transactionId,
    },
    {
      session,
    },
  );

  if (!currentAttempt) {
    throw new Error('Payment Attempt disappeared during manual review.');
  }

  const currentOrder = await orders.findOne(
    {
      _id: attempt.orderId,
      'buyer.userId': attempt.buyerId,
    },
    {
      session,
    },
  );

  // A repeated notification for the same completed payment
  // must not downgrade a paid Attempt.
  if (
    currentOrder?.paymentStatus === 'paid' &&
    currentOrder.payment.transactionId === attempt.transactionId
  ) {
    await paymentAttempts.updateOne(
      {
        _id: attempt._id,
        transactionId: attempt.transactionId,
      },
      {
        $set: {
          status: 'paid',
          validationId: String(validation.val_id ?? ''),
          bankTransactionId: getBankTransactionId(validation),
          gatewayStatus: typeof validation.status === 'string' ? validation.status : null,
          riskLevel: getRiskLevel(validation.risk_level),
          failureReason: null,
          activeOrderKey: null,
          paidAt: currentOrder.payment.paidAt ?? now,
          updatedAt: now,
        },
      },
      {
        session,
      },
    );

    return 'paid';
  }

  if (currentAttempt.status === 'paid') {
    return 'paid';
  }

  const orderKey = attempt.orderId.toHexString();

  // A late successful notification may belong to an Attempt
  // whose lock was already released and another Attempt started.
  // Do not violate the unique active-order index.
  const anotherLockedAttempt = await paymentAttempts.findOne(
    {
      orderId: attempt.orderId,
      _id: {
        $ne: attempt._id,
      },
      activeOrderKey: orderKey,
    },
    {
      session,
      projection: {
        _id: 1,
      },
    },
  );

  const activeOrderKey = anotherLockedAttempt ? null : orderKey;

  await paymentAttempts.updateOne(
    {
      _id: attempt._id,
      transactionId: attempt.transactionId,
      status: {
        $ne: 'paid',
      },
    },
    {
      $set: {
        status: 'review_required',
        validationId: String(validation.val_id ?? ''),
        bankTransactionId: getBankTransactionId(validation),
        gatewayStatus: typeof validation.status === 'string' ? validation.status : null,
        riskLevel: getRiskLevel(validation.risk_level),
        failureReason: reason.slice(0, 300),
        activeOrderKey,
        updatedAt: now,
      },
    },
    {
      session,
    },
  );

  // If the Order does not exist, retain the Attempt's
  // review status so an administrator can investigate it.
  if (!currentOrder) {
    return 'review_required';
  }

  // Never overwrite a different successful payment or a refund.
  if (
    currentOrder.paymentStatus === 'paid' ||
    currentOrder.paymentStatus === 'refunded' ||
    currentOrder.orderStatus === 'refunded'
  ) {
    return 'review_required';
  }

  // If the pending Order's time has already passed, preserve
  // its expiration while flagging the incoming payment.
  const nextOrderStatus =
    currentOrder.orderStatus === 'pending_payment' &&
    currentOrder.expiresAt.getTime() <= now.getTime()
      ? 'expired'
      : currentOrder.orderStatus;

  await orders.updateOne(
    {
      _id: currentOrder._id,
      'buyer.userId': attempt.buyerId,
      paymentStatus: {
        $nin: ['paid', 'refunded'],
      },
      orderStatus: {
        $ne: 'refunded',
      },
    },
    {
      $set: {
        orderStatus: nextOrderStatus,
        paymentStatus: 'review_required',
        updatedAt: now,
      },
    },
    {
      session,
    },
  );

  return 'review_required';
}

// Wrap manual-review changes in a MongoDB transaction.
async function markForReview(
  attempt: PaymentAttemptDocument,
  validation: GatewayValidationResponse,
  reason: string,
): Promise<'paid' | 'review_required'> {
  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      return markAttemptForReviewInTransaction(attempt, validation, reason, session, new Date());
    }, TRANSACTION_OPTIONS);

    return result ?? 'review_required';
  } finally {
    await session.endSession();
  }
}

// Complete the Order and remove only the purchased Products
// from the Buyer's Cart in a single MongoDB transaction.
async function completeVerifiedPayment(
  attempt: PaymentAttemptDocument,
  validation: GatewayValidationResponse,
  bankTransactionId: string | null,
): Promise<'paid' | 'review_required'> {
  const paidAt = new Date();

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const currentOrder = await orders.findOne(
        {
          _id: attempt.orderId,
          'buyer.userId': attempt.buyerId,
        },
        {
          session,
        },
      );

      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attempt._id,
          transactionId: attempt.transactionId,
        },
        {
          session,
        },
      );

      if (!currentAttempt) {
        throw new Error('Payment Attempt was not found during completion.');
      }

      if (!currentOrder) {
        return markAttemptForReviewInTransaction(
          attempt,
          validation,
          'The associated Order was not found.',
          session,
          paidAt,
        );
      }

      // Repeated notifications for the same completed payment
      // must remain idempotent.
      if (
        currentOrder.paymentStatus === 'paid' &&
        currentOrder.payment.transactionId === attempt.transactionId
      ) {
        await paymentAttempts.updateOne(
          {
            _id: attempt._id,
            transactionId: attempt.transactionId,
          },
          {
            $set: {
              status: 'paid',
              validationId: String(validation.val_id ?? ''),
              bankTransactionId,
              gatewayStatus: typeof validation.status === 'string' ? validation.status : null,
              riskLevel: getRiskLevel(validation.risk_level),
              failureReason: null,
              activeOrderKey: null,
              paidAt: currentOrder.payment.paidAt ?? paidAt,
              updatedAt: paidAt,
            },
          },
          {
            session,
          },
        );

        return 'paid';
      }

      // A previous Attempt may already have paid this Order.
      // Never overwrite that successful transaction.
      if (currentOrder.paymentStatus === 'paid') {
        return markAttemptForReviewInTransaction(
          attempt,
          validation,
          'A different Payment Attempt has already paid this Order. Manual reconciliation is required.',
          session,
          paidAt,
        );
      }

      // A successful validation received after an Attempt has
      // failed, been cancelled or expired must be reviewed.
      const attemptIsActive =
        currentAttempt.status === 'initiating' || currentAttempt.status === 'pending';

      const orderIsEligible =
        currentOrder.orderStatus === 'pending_payment' &&
        currentOrder.paymentStatus === 'pending' &&
        currentOrder.expiresAt.getTime() > paidAt.getTime();

      if (!attemptIsActive || !orderIsEligible) {
        return markAttemptForReviewInTransaction(
          attempt,
          validation,
          'Payment was validated, but the Attempt or Order is no longer eligible for automatic completion.',
          session,
          paidAt,
        );
      }

      const orderUpdate = await orders.updateOne(
        {
          _id: attempt.orderId,
          'buyer.userId': attempt.buyerId,
          orderStatus: 'pending_payment',
          paymentStatus: 'pending',
          expiresAt: {
            $gt: paidAt,
          },
        },
        {
          $set: {
            orderStatus: 'completed',
            paymentStatus: 'paid',
            payment: {
              provider: 'sslcommerz',
              transactionId: attempt.transactionId,
              paidAt,
            },
            updatedAt: paidAt,
          },
        },
        {
          session,
        },
      );

      if (orderUpdate.modifiedCount !== 1) {
        throw new Error('Order payment state changed during verification.');
      }

      const attemptUpdate = await paymentAttempts.updateOne(
        {
          _id: attempt._id,
          transactionId: attempt.transactionId,
          status: {
            $in: ['initiating', 'pending'],
          },
        },
        {
          $set: {
            status: 'paid',
            validationId: String(validation.val_id ?? ''),
            bankTransactionId,
            gatewayStatus: typeof validation.status === 'string' ? validation.status : null,
            riskLevel: getRiskLevel(validation.risk_level),
            failureReason: null,
            activeOrderKey: null,
            paidAt,
            updatedAt: paidAt,
          },
        },
        {
          session,
        },
      );

      if (attemptUpdate.modifiedCount !== 1) {
        throw new Error('Payment Attempt changed during verification.');
      }

      // Remove only the Products in this paid Order.
      // New or unrelated Cart items remain untouched.
      const productIds = Array.from(new Set(currentOrder.items.map(item => item.productId)));

      const cartUpdate = {
        $pull: {
          cart: {
            productId: {
              $in: productIds,
            },
          },
        },
      } as unknown as UpdateFilter<UserCartDocument>;

      await users.updateOne(
        {
          _id: new ObjectId(attempt.buyerId),
        },
        cartUpdate,
        {
          session,
        },
      );

      return 'paid' as const;
    }, TRANSACTION_OPTIONS);

    return result ?? 'review_required';
  } finally {
    await session.endSession();
  }
}

// Receive an IPN, verify its signature, then validate the transaction.
export async function processPaymentIpn(input: unknown): Promise<{
  status: 'paid' | 'review_required' | 'failed' | 'cancelled' | 'ignored';
  transactionId: string;
}> {
  const payload = toRecord(input);

  if (!payload || !verifyIpnSignature(payload)) {
    throw new PaymentIpnError(400, 'SSLCOMMERZ IPN signature verification failed.');
  }

  const transactionId = payload.tran_id;

  const incomingStatus = payload.status?.toUpperCase() as IpnStatus | undefined;

  if (!transactionId || transactionId.length > 30 || !incomingStatus) {
    throw new PaymentIpnError(400, 'Invalid SSLCOMMERZ IPN transaction data.');
  }

  const attempt = await paymentAttempts.findOne({
    transactionId,
    provider: 'sslcommerz',
  });

  if (!attempt) {
    throw new PaymentIpnError(404, 'Payment Attempt was not found.');
  }

  // Non-success notifications are processed only after
  // their SSLCOMMERZ signature has been verified.
  if (
    incomingStatus === 'FAILED' ||
    incomingStatus === 'CANCELLED' ||
    incomingStatus === 'EXPIRED' ||
    incomingStatus === 'UNATTEMPTED'
  ) {
    const finalStatus =
      incomingStatus === 'CANCELLED' || incomingStatus === 'UNATTEMPTED' ? 'cancelled' : 'failed';

    if (attempt.status === 'paid' || attempt.status === 'review_required') {
      return {
        status: attempt.status === 'paid' ? 'paid' : 'review_required',
        transactionId,
      };
    }

    await paymentAttempts.updateOne(
      {
        _id: attempt._id,
        transactionId,
        status: {
          $in: ['initiating', 'pending'],
        },
      },
      {
        $set: {
          status: finalStatus,
          gatewayStatus: incomingStatus,
          failureReason: incomingStatus,
          activeOrderKey: null,
          updatedAt: new Date(),
        },
      },
    );

    return {
      status: finalStatus,
      transactionId,
    };
  }

  if (incomingStatus !== 'VALID' && incomingStatus !== 'VALIDATED') {
    return {
      status: 'ignored',
      transactionId,
    };
  }

  if (!payload.val_id || payload.val_id.length > 200) {
    throw new PaymentIpnError(400, 'SSLCOMMERZ Validation ID is missing or invalid.');
  }

  // Ask SSLCOMMERZ directly whether the transaction is valid.
  let validation: GatewayValidationResponse;

  try {
    validation = await validateGatewayTransaction(payload.val_id);
  } catch (error) {
    if (error instanceof PaymentGatewayError) {
      throw new PaymentIpnError(error.statusCode, error.message);
    }

    throw error;
  }

  if (validation.status !== 'VALID' && validation.status !== 'VALIDATED') {
    throw new PaymentIpnError(400, 'SSLCOMMERZ did not confirm a successful transaction.');
  }

  // The validation ID and transaction ID must match the
  // signed IPN. A different transaction must never be linked.
  const transactionIdentityMatches =
    validation.tran_id === attempt.transactionId && validation.val_id === payload.val_id;

  if (!transactionIdentityMatches) {
    throw new PaymentIpnError(
      400,
      'SSLCOMMERZ Transaction identity does not match the Payment Attempt.',
    );
  }

  const expectedValuesMatch =
    validation.currency_type === attempt.currency &&
    validation.value_a === attempt.orderId.toHexString() &&
    validation.value_b === attempt._id.toHexString() &&
    validation.value_c === attempt.buyerId;

  const validatedAmount = Number(validation.currency_amount);

  const amountMatches =
    Number.isFinite(validatedAmount) &&
    moneyToCents(validatedAmount) === moneyToCents(attempt.amount);

  // The gateway confirmed a real transaction, but its
  // amount, currency or references do not match our records.
  // Do not silently reject it and allow another payment.
  if (!expectedValuesMatch || !amountMatches) {
    const reviewStatus = await markForReview(
      attempt,
      validation,
      'SSLCOMMERZ validated the transaction, but its amount, currency or reference values do not match the stored Order.',
    );

    return {
      status: reviewStatus,
      transactionId,
    };
  }

  const riskLevel = getRiskLevel(validation.risk_level);

  const bankTransactionId = getBankTransactionId(validation);

  if (riskLevel === null) {
    const reviewStatus = await markForReview(
      attempt,
      validation,
      'SSLCOMMERZ returned an unknown Payment risk level. Manual verification is required.',
    );

    return {
      status: reviewStatus,
      transactionId,
    };
  }

  if (attempt.status === 'paid' || attempt.status === 'review_required') {
    return {
      status: attempt.status === 'paid' ? 'paid' : 'review_required',
      transactionId,
    };
  }

  // A high-risk transaction must never automatically
  // grant purchase completion or download access.
  if (riskLevel === 1) {
    const reviewStatus = await markForReview(
      attempt,
      validation,
      'SSLCOMMERZ marked this transaction as high risk. Manual verification is required.',
    );

    return {
      status: reviewStatus,
      transactionId,
    };
  }

  const completionStatus = await completeVerifiedPayment(attempt, validation, bankTransactionId);

  return {
    status: completionStatus,
    transactionId,
  };
}
