import { randomBytes } from 'node:crypto';

import {
  MongoServerError,
  ObjectId,
} from 'mongodb';

import { env } from '../../config/env.js';

import { database } from '../../database/mongodb.js';

import {
  ORDER_EXPIRATION_MS,
} from '../order/order.constants.js';

import type {
  OrderDocument,
} from '../order/order.types.js';

import type {
  PaymentAttemptDocument,
  PaymentBillingDetails,
} from './payment.types.js';

import type {
  CreatePaymentSessionInput,
} from './payment.validation.js';

const orders =
  database.collection<OrderDocument>('orders');

const paymentAttempts =
  database.collection<PaymentAttemptDocument>(
    'paymentAttempts',
  );

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const REQUEST_TIMEOUT_MS = 20_000;

interface GatewaySessionResponse {
  status?: unknown;
  GatewayPageURL?: unknown;
  sessionkey?: unknown;
  failedreason?: unknown;
}

export class PaymentServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentServiceError';
  }
}

function isDuplicateKeyError(
  error: unknown,
): boolean {
  return (
    error instanceof MongoServerError &&
    error.code === 11000
  );
}

function generateTransactionId(): string {
  // Maximum length remains below SSLCOMMERZ's 30-character limit.
  return (
    `PM${Date.now()}` +
    randomBytes(6).toString('hex').toUpperCase()
  );
}

function getGatewayApiUrl(): string {
  return env.SSLCOMMERZ_MODE === 'live'
    ? 'https://securepay.sslcommerz.com/gwprocess/v4/api.php'
    : 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php';
}

function getGatewayPageHost(): string {
  return env.SSLCOMMERZ_MODE === 'live'
    ? 'securepay.sslcommerz.com'
    : 'sandbox.sslcommerz.com';
}

function getCallbackBaseUrl(): string {
  const baseUrl =
    env.SSLCOMMERZ_CALLBACK_BASE_URL ??
    env.BETTER_AUTH_URL;

  return baseUrl.replace(/\/+$/, '');
}

function getSafeGatewayPageUrl(
  value: unknown,
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PaymentServiceError(
      502,
      'SSLCOMMERZ did not return a Payment Page URL.',
    );
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(value);
  } catch {
    throw new PaymentServiceError(
      502,
      'SSLCOMMERZ returned an invalid Payment Page URL.',
    );
  }

  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.hostname !== getGatewayPageHost()
  ) {
    throw new PaymentServiceError(
      502,
      'SSLCOMMERZ returned an unexpected Payment Page URL.',
    );
  }

  return parsedUrl.toString();
}

function getPaymentBillingDetails(
  input: CreatePaymentSessionInput,
): PaymentBillingDetails {
  return {
    phone: input.billingDetails.phone,

    addressLine1: input.billingDetails.addressLine1,

    addressLine2:
      input.billingDetails.addressLine2?.trim() || null,

    city: input.billingDetails.city,

    postalCode: input.billingDetails.postalCode,

    country: input.billingDetails.country,
  };
}

async function getExistingActiveAttempt(
  orderId: ObjectId,
  now: Date,
) {
  return paymentAttempts.findOne({
    orderId,

    activeOrderKey: orderId.toHexString(),

    status: {
      $in: ['initiating', 'pending'],
    },

    expiresAt: {
      $gt: now,
    },
  });
}

function createGatewayParameters(
  attempt: PaymentAttemptDocument,
  order: OrderDocument,
): URLSearchParams {
  const callbackBaseUrl = getCallbackBaseUrl();

  const productName = order.items
    .map((item) => item.productName)
    .slice(0, 5)
    .join(', ')
    .slice(0, 255) || 'PixelMart Digital Products';

  const parameters = new URLSearchParams();

  // Store credentials stay on the Backend only.
  parameters.set(
    'store_id',
    env.SSLCOMMERZ_STORE_ID,
  );

  parameters.set(
    'store_passwd',
    env.SSLCOMMERZ_STORE_PASSWORD,
  );

  parameters.set(
    'total_amount',
    order.total.toFixed(2),
  );

  parameters.set(
    'currency',
    order.currency,
  );

  parameters.set(
    'tran_id',
    attempt.transactionId,
  );

  parameters.set(
    'success_url',
    `${callbackBaseUrl}/api/payments/callback/success`,
  );

  parameters.set(
    'fail_url',
    `${callbackBaseUrl}/api/payments/callback/fail`,
  );

  parameters.set(
    'cancel_url',
    `${callbackBaseUrl}/api/payments/callback/cancel`,
  );

  parameters.set(
    'ipn_url',
    `${callbackBaseUrl}/api/payments/ipn`,
  );

  // Buyer information comes from the trusted Order snapshot.
  parameters.set(
    'cus_name',
    order.buyer.name,
  );

  parameters.set(
    'cus_email',
    order.buyer.email,
  );

  parameters.set(
    'cus_add1',
    attempt.billingDetails.addressLine1,
  );

  parameters.set(
    'cus_add2',
    attempt.billingDetails.addressLine2 ?? '',
  );

  parameters.set(
    'cus_city',
    attempt.billingDetails.city,
  );

  parameters.set(
    'cus_postcode',
    attempt.billingDetails.postalCode,
  );

  parameters.set(
    'cus_country',
    attempt.billingDetails.country,
  );

  parameters.set(
    'cus_phone',
    attempt.billingDetails.phone,
  );

  // PixelMart sells digital products, not physical goods.
  parameters.set(
    'shipping_method',
    'NO',
  );

  parameters.set(
    'product_name',
    productName,
  );

  parameters.set(
    'product_category',
    'Digital Products',
  );

  parameters.set(
    'product_profile',
    'non-physical-goods',
  );

  parameters.set(
    'num_of_item',
    String(order.itemCount),
  );

  // Additional values returned by SSLCOMMERZ
  // help reconcile the callback with our database.
  parameters.set(
    'value_a',
    order._id.toHexString(),
  );

  parameters.set(
    'value_b',
    attempt._id.toHexString(),
  );

  parameters.set(
    'value_c',
    attempt.buyerId,
  );

  return parameters;
}

// Create one secure Hosted Payment Session for a Buyer's Order.
export async function createPaymentSession(
  userId: string,
  input: CreatePaymentSessionInput,
): Promise<{
  attemptId: string;
  transactionId: string;
  gatewayPageUrl: string;
  amount: number;
  currency: 'USD';
  reused: boolean;
}> {
  if (
    typeof userId !== 'string' ||
    !OBJECT_ID_PATTERN.test(userId)
  ) {
    throw new PaymentServiceError(
      401,
      'Invalid authenticated Buyer identifier.',
    );
  }

  const buyerId = new ObjectId(userId).toHexString();

  // Do not allow another Payment Session while this Buyer
  // has an unresolved Payment Review on any previous Order.
  const unresolvedPaymentReview = await orders.findOne(
    {
      'buyer.userId': buyerId,
      paymentStatus: 'review_required',
    },
    {
      projection: {
        orderNumber: 1,
      },
    },
  );

  if (unresolvedPaymentReview) {
    throw new PaymentServiceError(
      409,
      'Your previous payment is still under review. New Payment Sessions are temporarily unavailable until that review is resolved.',
    );
  }

  const orderId = new ObjectId(input.orderId);

  const now = new Date();

  // An Order can only be paid by its authenticated Buyer.
  const order = await orders.findOne({
    _id: orderId,
    'buyer.userId': buyerId,
  });

  if (!order) {
    throw new PaymentServiceError(
      404,
      'Order was not found.',
    );
  }

  if (
    order.orderStatus !== 'pending_payment' ||
    order.paymentStatus !== 'pending'
  ) {
    throw new PaymentServiceError(
      409,
      'This Order is not awaiting payment.',
    );
  }

  if (order.expiresAt.getTime() <= now.getTime()) {
    throw new PaymentServiceError(
      409,
      'This Order has expired. Please create a new Order.',
    );
  }

  if (
    !Number.isFinite(order.total) ||
    order.total <= 0
  ) {
    throw new PaymentServiceError(
      409,
      'This Order has an invalid payment amount.',
    );
  }

  // Reuse an existing valid Session instead of creating
  // another Gateway transaction for the same Order.
  const existingAttempt = await getExistingActiveAttempt(
    orderId,
    now,
  );

  if (existingAttempt) {
    if (existingAttempt.gatewayPageUrl) {
      return {
        attemptId: existingAttempt._id.toHexString(),

        transactionId: existingAttempt.transactionId,

        gatewayPageUrl: existingAttempt.gatewayPageUrl,

        amount: existingAttempt.amount,

        currency: existingAttempt.currency,

        reused: true,
      };
    }

    throw new PaymentServiceError(
      409,
      'A Payment Session is already being initialized. Please try again shortly.',
    );
  }

  // Give the Buyer a fresh 30-minute payment window
  // after starting the Gateway Session.
  const sessionExpiresAt = new Date(
    now.getTime() + ORDER_EXPIRATION_MS,
  );

  // Only extend an active, unpaid Order.
  const orderUpdate = await orders.updateOne(
    {
      _id: orderId,

      'buyer.userId': buyerId,

      orderStatus: 'pending_payment',

      paymentStatus: 'pending',

      expiresAt: {
        $gt: now,
      },
    },
    {
      $set: {
        expiresAt: sessionExpiresAt,
        updatedAt: now,
      },
    },
  );

  if (orderUpdate.matchedCount !== 1) {
    throw new PaymentServiceError(
      409,
      'This Order is no longer available for payment.',
    );
  }

  const attemptId = new ObjectId();

  const attempt: PaymentAttemptDocument = {
    _id: attemptId,

    orderId,

    orderNumber: order.orderNumber,

    buyerId,

    provider: 'sslcommerz',

    transactionId: generateTransactionId(),

    gatewaySessionKey: null,

    gatewayPageUrl: null,

    amount: order.total,

    currency: order.currency,

    status: 'initiating',

    billingDetails: getPaymentBillingDetails(input),

    validationId: null,

    bankTransactionId: null,

    gatewayStatus: null,

    riskLevel: null,

    failureReason: null,

    activeOrderKey: orderId.toHexString(),

    createdAt: now,

    updatedAt: now,

    expiresAt: sessionExpiresAt,

    paidAt: null,
  };

  try {
    await paymentAttempts.insertOne(attempt);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const concurrentAttempt =
        await getExistingActiveAttempt(orderId, new Date());

      if (concurrentAttempt?.gatewayPageUrl) {
        return {
          attemptId: concurrentAttempt._id.toHexString(),

          transactionId: concurrentAttempt.transactionId,

          gatewayPageUrl: concurrentAttempt.gatewayPageUrl,

          amount: concurrentAttempt.amount,

          currency: concurrentAttempt.currency,

          reused: true,
        };
      }

      throw new PaymentServiceError(
        409,
        'Another Payment Session is already active for this Order.',
      );
    }

    throw error;
  }

  try {
    const gatewayResponse = await fetch(
      getGatewayApiUrl(),
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },

        body: createGatewayParameters(
          attempt,
          order,
        ),

        signal: AbortSignal.timeout(
          REQUEST_TIMEOUT_MS,
        ),
      },
    );

    if (!gatewayResponse.ok) {
      throw new Error(
        `SSLCOMMERZ returned HTTP ${gatewayResponse.status}.`,
      );
    }

    const responseData =
      await gatewayResponse.json() as GatewaySessionResponse;

    if (responseData.status !== 'SUCCESS') {
      const failureReason =
        typeof responseData.failedreason === 'string'
          ? responseData.failedreason.slice(0, 200)
          : 'SSLCOMMERZ rejected the Payment Session request.';

      throw new PaymentServiceError(
        502,
        failureReason,
      );
    }

    const gatewayPageUrl = getSafeGatewayPageUrl(
      responseData.GatewayPageURL,
    );

    const sessionKey =
      typeof responseData.sessionkey === 'string'
        ? responseData.sessionkey
        : null;

    const completedAt = new Date();

    const attemptUpdate =
      await paymentAttempts.updateOne(
        {
          _id: attemptId,

          status: 'initiating',
        },
        {
          $set: {
            status: 'pending',

            gatewaySessionKey: sessionKey,

            gatewayPageUrl,

            gatewayStatus: 'SUCCESS',

            updatedAt: completedAt,
          },
        },
      );

    if (attemptUpdate.modifiedCount !== 1) {
      throw new Error(
        'Unable to save the SSLCOMMERZ Session response.',
      );
    }

    return {
      attemptId: attemptId.toHexString(),

      transactionId: attempt.transactionId,

      gatewayPageUrl,

      amount: attempt.amount,

      currency: attempt.currency,

      reused: false,
    };
  } catch (error) {
    const failureReason =
      error instanceof PaymentServiceError
        ? error.message
        : 'Unable to communicate with SSLCOMMERZ. Please try again.';

    await paymentAttempts.updateOne(
      {
        _id: attemptId,

        status: 'initiating',
      },
      {
        $set: {
          status: 'failed',

          gatewayStatus: 'SESSION_REQUEST_FAILED',

          failureReason: failureReason.slice(0, 200),

          activeOrderKey: null,

          updatedAt: new Date(),
        },
      },
    );

    if (error instanceof PaymentServiceError) {
      throw error;
    }

    throw new PaymentServiceError(
      502,
      'Unable to create a Payment Session. Please try again.',
    );
  }
}
