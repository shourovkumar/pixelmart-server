import { ObjectId, type Filter, type UpdateFilter } from 'mongodb';

import { database, mongoClient } from '../../database/mongodb.js';

import {
  validateGatewayTransaction,
  type GatewayValidationResponse,
} from './payment.gateway.service.js';

import type {
  FulfillPaymentReviewInput,
  ListPaymentReviewsInput,
  RecordManualVerificationInput,
} from './payment.admin.validation.js';

import type { PaymentAttemptDocument } from './payment.types.js';

import type {
  PaymentReviewAuditAction,
  PaymentReviewAuditDocument,
} from './payment.review-audit.types.js';

import type { OrderDocument } from '../order/order.types.js';

import type { UserCartDocument } from '../cart/cart.types.js';

const paymentAttempts = database.collection<PaymentAttemptDocument>('paymentAttempts');

const paymentReviewAudits = database.collection<PaymentReviewAuditDocument>('paymentReviewAudits');

const orders = database.collection<OrderDocument>('orders');

const users = database.collection<UserCartDocument>('user');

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

export class PaymentAdminServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentAdminServiceError';
  }
}

interface GatewayMatchReport {
  gatewayStatus: string | null;

  validationId: string | null;

  bankTransactionId: string | null;

  riskLevel: 0 | 1 | null;

  matches: boolean;

  mismatchReasons: string[];
}

type FulfillmentOutcome =
  | {
      status: 'fulfilled' | 'already_paid';
      orderNumber: string;
      paidAt: Date;
    }
  | {
      status: 'blocked';
      reason: string;
    };

function getObjectId(value: string, fieldName: string): ObjectId {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
    throw new PaymentAdminServiceError(400, `Invalid ${fieldName}.`);
  }

  return new ObjectId(value);
}

function getAdminId(adminId: string): string {
  if (typeof adminId !== 'string' || !OBJECT_ID_PATTERN.test(adminId)) {
    throw new PaymentAdminServiceError(401, 'Invalid authenticated Admin identifier.');
  }

  return new ObjectId(adminId).toHexString();
}

function getString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeAttempt(attempt: PaymentAttemptDocument) {
  return {
    id: attempt._id.toHexString(),

    orderId: attempt.orderId.toHexString(),

    orderNumber: attempt.orderNumber,

    buyerId: attempt.buyerId,

    provider: attempt.provider,

    transactionId: attempt.transactionId,

    amount: attempt.amount,

    currency: attempt.currency,

    status: attempt.status,

    validationId: attempt.validationId,

    bankTransactionId: attempt.bankTransactionId,

    gatewayStatus: attempt.gatewayStatus,

    riskLevel: attempt.riskLevel,

    failureReason: attempt.failureReason,

    createdAt: attempt.createdAt,

    updatedAt: attempt.updatedAt,

    expiresAt: attempt.expiresAt,

    paidAt: attempt.paidAt,
  };
}

// Admin receives only operational Order information.
// Private file storage keys, Seller IDs, Seller earnings
// and Platform commission are intentionally excluded.
function serializeAdminOrder(order: OrderDocument) {
  return {
    id: order._id.toHexString(),

    orderNumber: order.orderNumber,

    buyer: {
      userId: order.buyer.userId,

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
    })),

    itemCount: order.itemCount,

    currency: order.currency,

    subtotal: order.subtotal,

    total: order.total,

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

function serializeAudit(audit: PaymentReviewAuditDocument) {
  return {
    id: audit._id.toHexString(),

    attemptId: audit.attemptId.toHexString(),

    orderId: audit.orderId.toHexString(),

    transactionId: audit.transactionId,

    adminId: audit.adminId,

    action: audit.action,

    note: audit.note,

    gatewayStatus: audit.gatewayStatus,

    validationId: audit.validationId,

    riskLevel: audit.riskLevel,

    refundReferenceId: audit.refundReferenceId,

    refundTransactionId: audit.refundTransactionId,

    createdAt: audit.createdAt,
  };
}

function createAuditRecord(
  attempt: PaymentAttemptDocument,
  adminId: string,
  action: PaymentReviewAuditAction,
  note: string | null,
  gatewayStatus: string | null = null,
  validationId: string | null = null,
  riskLevel: 0 | 1 | null = null,
  createdAt: Date = new Date(),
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

    validationId,

    riskLevel,

    refundReferenceId: null,

    refundTransactionId: null,

    createdAt,
  };
}

async function getPaymentAttemptById(attemptId: string): Promise<PaymentAttemptDocument> {
  const attemptObjectId = getObjectId(attemptId, 'Payment Attempt identifier');

  const attempt = await paymentAttempts.findOne({
    _id: attemptObjectId,
  });

  if (!attempt) {
    throw new PaymentAdminServiceError(404, 'Payment Attempt was not found.');
  }

  return attempt;
}

async function getReviewAttemptById(attemptId: string): Promise<PaymentAttemptDocument> {
  const attempt = await getPaymentAttemptById(attemptId);

  if (attempt.status !== 'review_required') {
    throw new PaymentAdminServiceError(409, 'This Payment Attempt is not awaiting manual review.');
  }

  if (!attempt.validationId) {
    throw new PaymentAdminServiceError(
      409,
      'This Payment Attempt does not have a Gateway Validation ID.',
    );
  }

  return attempt;
}

// Check the authoritative Gateway response against all
// references originally sent during Payment Session creation.
function inspectGatewayValidation(
  attempt: PaymentAttemptDocument,
  validation: GatewayValidationResponse,
): GatewayMatchReport {
  const gatewayStatus = getString(validation.status);

  const validationId = getString(validation.val_id);

  const bankTransactionId = getString(validation.bank_tran_id);

  const riskLevel = getRiskLevel(validation.risk_level);

  const validatedAmount = Number(validation.currency_amount);

  const amountMatches =
    Number.isFinite(validatedAmount) &&
    moneyToCents(validatedAmount) === moneyToCents(attempt.amount);

  const checks: Array<{
    label: string;
    matches: boolean;
  }> = [
    {
      label: 'Gateway transaction status is not VALID or VALIDATED.',
      matches: gatewayStatus === 'VALID' || gatewayStatus === 'VALIDATED',
    },
    {
      label: 'Gateway transaction ID does not match.',
      matches: validation.tran_id === attempt.transactionId,
    },
    {
      label: 'Gateway Validation ID does not match.',
      matches: validationId === attempt.validationId,
    },
    {
      label: 'Payment currency does not match.',
      matches: validation.currency_type === attempt.currency,
    },
    {
      label: 'Payment amount does not match.',
      matches: amountMatches,
    },
    {
      label: 'Order reference does not match.',
      matches: validation.value_a === attempt.orderId.toHexString(),
    },
    {
      label: 'Payment Attempt reference does not match.',
      matches: validation.value_b === attempt._id.toHexString(),
    },
    {
      label: 'Buyer reference does not match.',
      matches: validation.value_c === attempt.buyerId,
    },
    {
      label: 'Gateway returned an unknown risk level.',
      matches: riskLevel !== null,
    },
  ];

  const mismatchReasons = checks.filter(check => !check.matches).map(check => check.label);

  return {
    gatewayStatus,

    validationId,

    bankTransactionId,

    riskLevel,

    matches: mismatchReasons.length === 0,

    mismatchReasons,
  };
}

function createRevalidationNote(report: GatewayMatchReport): string {
  if (report.matches) {
    return (
      'Gateway revalidation completed. Transaction ID, Validation ID, ' +
      'amount, currency and Order references match the stored records.'
    );
  }

  return ('Gateway revalidation detected mismatches: ' + report.mismatchReasons.join(' ')).slice(
    0,
    1000,
  );
}

// Revalidation and its Audit entry are committed together.
async function saveGatewayRevalidation(
  attempt: PaymentAttemptDocument,
  adminId: string,
  report: GatewayMatchReport,
): Promise<void> {
  const session = mongoClient.startSession();

  try {
    await session.withTransaction(async () => {
      const currentAttempt = await paymentAttempts.findOne(
        {
          _id: attempt._id,

          transactionId: attempt.transactionId,
        },
        {
          session,
        },
      );

      if (!currentAttempt || currentAttempt.status !== 'review_required') {
        throw new PaymentAdminServiceError(
          409,
          'Payment Attempt changed during Gateway revalidation.',
        );
      }

      const now = new Date();

      const updateResult = await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,

          transactionId: currentAttempt.transactionId,

          status: 'review_required',
        },
        {
          $set: {
            gatewayStatus: report.gatewayStatus,

            bankTransactionId: report.bankTransactionId,

            riskLevel: report.riskLevel,

            updatedAt: now,
          },
        },
        {
          session,
        },
      );

      if (updateResult.modifiedCount !== 1) {
        throw new PaymentAdminServiceError(
          409,
          'Payment Attempt changed before the revalidation result could be saved.',
        );
      }

      const audit = createAuditRecord(
        currentAttempt,
        adminId,
        'review_revalidated',
        createRevalidationNote(report),
        report.gatewayStatus,
        report.validationId,
        report.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(audit, {
        session,
      });
    }, TRANSACTION_OPTIONS);
  } finally {
    await session.endSession();
  }
}

// Retrieve the Admin Payment Review queue.
export async function listPaymentReviews(input: ListPaymentReviewsInput) {
  const skip = (input.page - 1) * input.limit;

  if (!Number.isSafeInteger(skip)) {
    throw new PaymentAdminServiceError(400, 'Requested Payment Review page is too large.');
  }

  const filter: Filter<PaymentAttemptDocument> = {};

  if (input.status === 'review_required') {
    filter.status = 'review_required';
  }

  if (input.search) {
    const searchPattern = new RegExp(escapeRegex(input.search), 'i');

    filter.$or = [
      {
        transactionId: searchPattern,
      },
      {
        orderNumber: searchPattern,
      },
      {
        buyerId: searchPattern,
      },
    ];
  }

  const [attempts, totalItems] = await Promise.all([
    paymentAttempts
      .find(filter)
      .sort({
        createdAt: -1,
        _id: -1,
      })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    paymentAttempts.countDocuments(filter),
  ]);

  const orderIds = attempts.map(attempt => attempt.orderId);

  const relatedOrders =
    orderIds.length > 0
      ? await orders
          .find({
            _id: {
              $in: orderIds,
            },
          })
          .toArray()
      : [];

  const orderMap = new Map<string, OrderDocument>();

  for (const order of relatedOrders) {
    orderMap.set(order._id.toHexString(), order);
  }

  const totalPages = Math.ceil(totalItems / input.limit);

  return {
    items: attempts.map(attempt => {
      const order = orderMap.get(attempt.orderId.toHexString());

      return {
        ...serializeAttempt(attempt),

        order: order
          ? {
              buyerName: order.buyer.name,

              buyerEmail: order.buyer.email,

              orderStatus: order.orderStatus,

              paymentStatus: order.paymentStatus,

              total: order.total,

              currency: order.currency,
            }
          : null,
      };
    }),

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

// Retrieve one Payment Attempt, its safe Order details
// and the most recent Audit History.
export async function getPaymentReviewDetails(attemptId: string) {
  const attempt = await getPaymentAttemptById(attemptId);

  const [order, auditHistory] = await Promise.all([
    orders.findOne({
      _id: attempt.orderId,

      'buyer.userId': attempt.buyerId,
    }),

    paymentReviewAudits
      .find({
        attemptId: attempt._id,
      })
      .sort({
        createdAt: -1,
        _id: -1,
      })
      .limit(100)
      .toArray(),
  ]);

  return {
    attempt: serializeAttempt(attempt),

    order: order ? serializeAdminOrder(order) : null,

    auditHistory: auditHistory.map(serializeAudit),
  };
}

// Ask SSLCOMMERZ to validate the transaction again.
// This operation does not Fulfill the Order.
export async function revalidatePaymentReview(attemptId: string, adminId: string) {
  const normalizedAdminId = getAdminId(adminId);

  const attempt = await getReviewAttemptById(attemptId);

  const validation = await validateGatewayTransaction(attempt.validationId as string);

  const report = inspectGatewayValidation(attempt, validation);

  await saveGatewayRevalidation(attempt, normalizedAdminId, report);

  const manualVerification = await paymentReviewAudits.findOne({
    attemptId: attempt._id,

    action: 'manual_verification_recorded',

    note: {
      $regex: /^Verification method: (gateway_portal|merchant_support)\./,
    },
  });

  const manualVerificationRecorded = Boolean(manualVerification);

  const canFulfill =
    report.matches &&
    (report.riskLevel === 0 || (report.riskLevel === 1 && manualVerificationRecorded));

  return {
    attemptId: attempt._id.toHexString(),

    transactionId: attempt.transactionId,

    ...report,

    manualVerificationRecorded,

    canFulfill,
  };
}

// Record an Admin's independent verification method and
// explanation. This does not mark the Payment as paid.
export async function recordManualPaymentVerification(
  attemptId: string,
  adminId: string,
  input: RecordManualVerificationInput,
) {
  const normalizedAdminId = getAdminId(adminId);

  const attemptObjectId = getObjectId(attemptId, 'Payment Attempt identifier');

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async () => {
      const attempt = await paymentAttempts.findOne(
        {
          _id: attemptObjectId,
        },
        {
          session,
        },
      );

      if (!attempt) {
        throw new PaymentAdminServiceError(404, 'Payment Attempt was not found.');
      }

      if (attempt.status !== 'review_required') {
        throw new PaymentAdminServiceError(
          409,
          'Manual verification can only be recorded for a Payment under review.',
        );
      }

      const order = await orders.findOne(
        {
          _id: attempt.orderId,

          'buyer.userId': attempt.buyerId,
        },
        {
          session,
        },
      );

      if (
        order &&
        (order.paymentStatus === 'paid' ||
          order.paymentStatus === 'refunded' ||
          order.orderStatus === 'refunded')
      ) {
        throw new PaymentAdminServiceError(
          409,
          'This Order is already paid or refunded and cannot receive a new manual verification record.',
        );
      }

      const now = new Date();

      const audit = createAuditRecord(
        attempt,
        normalizedAdminId,
        'manual_verification_recorded',
        `Verification method: ${input.verificationMethod}. ${input.note}`,
        attempt.gatewayStatus,
        attempt.validationId,
        attempt.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(audit, {
        session,
      });

      return serializeAudit(audit);
    }, TRANSACTION_OPTIONS);

    if (!result) {
      throw new PaymentAdminServiceError(500, 'Unable to record the manual verification.');
    }

    return result;
  } finally {
    await session.endSession();
  }
}

// Revalidate the Gateway transaction immediately before
// Fulfillment, then update Order, Attempt, Cart and Audit
// History within one MongoDB transaction.
export async function fulfillPaymentReview(
  attemptId: string,
  adminId: string,
  input: FulfillPaymentReviewInput,
) {
  const normalizedAdminId = getAdminId(adminId);

  const attempt = await getReviewAttemptById(attemptId);

  // Never trust an earlier successful revalidation.
  // Fetch authoritative Gateway data immediately before Fulfillment.
  const validation = await validateGatewayTransaction(attempt.validationId as string);

  const report = inspectGatewayValidation(attempt, validation);

  const session = mongoClient.startSession();

  try {
    const result = await session.withTransaction(async (): Promise<FulfillmentOutcome> => {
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
        throw new PaymentAdminServiceError(
          404,
          'Payment Attempt was not found during Fulfillment.',
        );
      }

      if (currentAttempt.status !== 'review_required') {
        throw new PaymentAdminServiceError(
          409,
          'This Payment Attempt is no longer awaiting review.',
        );
      }

      const currentOrder = await orders.findOne(
        {
          _id: currentAttempt.orderId,

          'buyer.userId': currentAttempt.buyerId,
        },
        {
          session,
        },
      );

      const now = new Date();

      // Persist the fresh Gateway response and its Audit entry
      // even when the transaction cannot be Fulfilled.
      const attemptValidationUpdate = await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,

          transactionId: currentAttempt.transactionId,

          status: 'review_required',
        },
        {
          $set: {
            gatewayStatus: report.gatewayStatus,

            bankTransactionId: report.bankTransactionId,

            riskLevel: report.riskLevel,

            updatedAt: now,
          },
        },
        {
          session,
        },
      );

      if (attemptValidationUpdate.modifiedCount !== 1) {
        throw new PaymentAdminServiceError(
          409,
          'Payment Attempt changed during Gateway verification.',
        );
      }

      const revalidationAudit = createAuditRecord(
        currentAttempt,
        normalizedAdminId,
        'review_revalidated',
        createRevalidationNote(report),
        report.gatewayStatus,
        report.validationId,
        report.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(revalidationAudit, {
        session,
      });

      if (!report.matches) {
        return {
          status: 'blocked',

          reason:
            'Gateway verification did not match the stored Payment Attempt. The Order has not been Fulfilled.',
        };
      }

      if (report.riskLevel === 1) {
        const manualVerification = await paymentReviewAudits.findOne(
          {
            attemptId: currentAttempt._id,

            action: 'manual_verification_recorded',

            note: {
              $regex: /^Verification method: (gateway_portal|merchant_support)\./,
            },
          },
          {
            session,
            sort: {
              createdAt: -1,
            },
          },
        );

        if (!manualVerification) {
          return {
            status: 'blocked',

            reason:
              'This is a high-risk transaction. Record an independent Manual Verification before Fulfillment.',
          };
        }
      }

      if (!currentOrder) {
        return {
          status: 'blocked',

          reason: 'The associated Order was not found. The Payment remains under review.',
        };
      }

      // Verify the Payment Attempt against the original Order.
      if (
        currentOrder.orderNumber !== currentAttempt.orderNumber ||
        currentOrder.currency !== currentAttempt.currency ||
        !Number.isFinite(currentOrder.total) ||
        currentOrder.total <= 0 ||
        moneyToCents(currentOrder.total) !== moneyToCents(currentAttempt.amount)
      ) {
        return {
          status: 'blocked',

          reason:
            'The stored Order total, currency or Order number does not match this Payment Attempt. Fulfillment is blocked.',
        };
      }

      // Refunded Orders can never be Fulfilled again.
      if (currentOrder.paymentStatus === 'refunded' || currentOrder.orderStatus === 'refunded') {
        return {
          status: 'blocked',

          reason: 'This Order has already been refunded and cannot be Fulfilled.',
        };
      }

      // Handle a state where the same transaction was already
      // successfully applied by another verified process.
      if (
        currentOrder.paymentStatus === 'paid' &&
        currentOrder.payment.transactionId === currentAttempt.transactionId
      ) {
        const existingPaidAt = currentOrder.payment.paidAt ?? now;

        const reconcileAttempt = await paymentAttempts.updateOne(
          {
            _id: currentAttempt._id,

            transactionId: currentAttempt.transactionId,

            status: 'review_required',
          },
          {
            $set: {
              status: 'paid',

              validationId: report.validationId,

              bankTransactionId: report.bankTransactionId,

              gatewayStatus: report.gatewayStatus,

              riskLevel: report.riskLevel,

              failureReason: null,

              activeOrderKey: null,

              paidAt: existingPaidAt,

              updatedAt: now,
            },
          },
          {
            session,
          },
        );

        if (reconcileAttempt.modifiedCount !== 1) {
          throw new PaymentAdminServiceError(
            409,
            'Payment Attempt changed while reconciling an already paid Order.',
          );
        }

        const alreadyPaidAudit = createAuditRecord(
          currentAttempt,
          normalizedAdminId,
          'order_fulfilled',
          `Order was already paid using this same transaction. Admin reconciliation: ${input.note}`,
          report.gatewayStatus,
          report.validationId,
          report.riskLevel,
          now,
        );

        await paymentReviewAudits.insertOne(alreadyPaidAudit, {
          session,
        });

        return {
          status: 'already_paid',

          orderNumber: currentOrder.orderNumber,

          paidAt: existingPaidAt,
        };
      }

      if (currentOrder.paymentStatus === 'paid') {
        return {
          status: 'blocked',

          reason:
            'A different transaction has already paid this Order. Manual reconciliation is required.',
        };
      }

      if (currentOrder.paymentStatus !== 'review_required') {
        return {
          status: 'blocked',

          reason: 'The Order is not in the expected Payment Review state.',
        };
      }

      // A previously cancelled Order must not silently
      // become a completed Order through this operation.
      if (
        currentOrder.orderStatus !== 'pending_payment' &&
        currentOrder.orderStatus !== 'expired'
      ) {
        return {
          status: 'blocked',

          reason: 'The Order status is not eligible for manual Fulfillment.',
        };
      }

      // Do not let a second successful Payment Attempt settle
      // an Order that already has another paid transaction.
      const anotherPaidAttempt = await paymentAttempts.findOne(
        {
          orderId: currentAttempt.orderId,

          status: 'paid',

          transactionId: {
            $ne: currentAttempt.transactionId,
          },
        },
        {
          session,

          projection: {
            _id: 1,
          },
        },
      );

      if (anotherPaidAttempt) {
        return {
          status: 'blocked',

          reason: 'Another Payment Attempt has already been marked as paid for this Order.',
        };
      }

      // An earlier Gateway Session may complete late.
      // Require reconciliation before Fulfillment.
      const unresolvedOtherAttempt = await paymentAttempts.findOne(
        {
          orderId: currentAttempt.orderId,

          _id: {
            $ne: currentAttempt._id,
          },

          $or: [
            {
              status: {
                $in: [
                  'initiating',
                  'pending',
                  'expired',
                  'review_required',
                ],
              },
            },
            {
              activeOrderKey: currentAttempt.orderId.toHexString(),
            },
          ],
        },
        {
          session,

          projection: {
            _id: 1,
            status: 1,
            transactionId: 1,
          },
        },
      );

      if (unresolvedOtherAttempt) {
        return {
          status: 'blocked',

          reason:
            'Another Payment Attempt for this Order is still unresolved. Reconcile all Gateway Sessions before Fulfillment.',
        };
      }

      // Complete the Order using a conditional update.
      const orderUpdate = await orders.updateOne(
        {
          _id: currentOrder._id,

          'buyer.userId': currentAttempt.buyerId,

          orderStatus: {
            $in: ['pending_payment', 'expired'],
          },

          paymentStatus: 'review_required',
        },
        {
          $set: {
            orderStatus: 'completed',

            paymentStatus: 'paid',

            payment: {
              provider: 'sslcommerz',

              transactionId: currentAttempt.transactionId,

              paidAt: now,
            },

            updatedAt: now,
          },
        },
        {
          session,
        },
      );

      if (orderUpdate.modifiedCount !== 1) {
        throw new PaymentAdminServiceError(
          409,
          'Order changed during Payment Fulfillment. No partial update was committed.',
        );
      }

      // Release the Attempt lock only after the Order update.
      const attemptUpdate = await paymentAttempts.updateOne(
        {
          _id: currentAttempt._id,

          transactionId: currentAttempt.transactionId,

          status: 'review_required',
        },
        {
          $set: {
            status: 'paid',

            validationId: report.validationId,

            bankTransactionId: report.bankTransactionId,

            gatewayStatus: report.gatewayStatus,

            riskLevel: report.riskLevel,

            failureReason: null,

            activeOrderKey: null,

            paidAt: now,

            updatedAt: now,
          },
        },
        {
          session,
        },
      );

      if (attemptUpdate.modifiedCount !== 1) {
        throw new PaymentAdminServiceError(
          409,
          'Payment Attempt changed during Fulfillment. The transaction will be rolled back.',
        );
      }

      // Remove only Products that belong to this paid Order.
      // Newly added and unrelated Cart entries remain untouched.
      const productIds = Array.from(new Set(currentOrder.items.map(item => item.productId)));

      if (productIds.length > 0) {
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
            _id: new ObjectId(currentAttempt.buyerId),
          },
          cartUpdate,
          {
            session,
          },
        );
      }

      // This Audit entry is committed in the same transaction
      // as Order, Payment Attempt and Cart updates.
      const fulfillmentAudit = createAuditRecord(
        currentAttempt,
        normalizedAdminId,
        'order_fulfilled',
        input.note,
        report.gatewayStatus,
        report.validationId,
        report.riskLevel,
        now,
      );

      await paymentReviewAudits.insertOne(fulfillmentAudit, {
        session,
      });

      return {
        status: 'fulfilled',

        orderNumber: currentOrder.orderNumber,

        paidAt: now,
      };
    }, TRANSACTION_OPTIONS);

    if (!result) {
      throw new PaymentAdminServiceError(500, 'Payment Fulfillment returned no result.');
    }

    if (result.status === 'blocked') {
      throw new PaymentAdminServiceError(409, result.reason);
    }

    return {
      status: result.status,

      orderNumber: result.orderNumber,

      transactionId: attempt.transactionId,

      paidAt: result.paidAt,
    };
  } finally {
    await session.endSession();
  }
}
