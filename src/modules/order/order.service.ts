import { createHash, randomBytes } from 'node:crypto';

import {
  MongoServerError,
  ObjectId,
} from 'mongodb';

import {
  database,
  mongoClient,
} from '../../database/mongodb.js';

import type { ProductDocument } from '../product/product.types.js';

import {
  BASIS_POINTS_DENOMINATOR,
  ORDER_CURRENCY,
  ORDER_EXPIRATION_MS,
  PLATFORM_COMMISSION_RATE_BPS,
} from './order.constants.js';

import {
  expirePendingOrdersForCart,
} from '../payment/payment.expiration.service.js';

import type {
  OrderBuyerSnapshot,
  OrderDocument,
  OrderItemDocument,
} from './order.types.js';

import type { CreateOrderInput } from './order.validation.js';

interface OrderBuyerUserDocument {
  _id: ObjectId;
  name?: string;
  email?: string;
  role?: string;
  accountStatus?: string;
  cart?: unknown[];
}

type StoredOrderProduct = ProductDocument & {
  _id: ObjectId;
};

export class OrderServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'OrderServiceError';
  }
}

const orders = database.collection<OrderDocument>('orders');

const users =
  database.collection<OrderBuyerUserDocument>('user');

const products =
  database.collection<StoredOrderProduct>('products');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function getBuyerObjectId(userId: string): ObjectId {
  if (!OBJECT_ID_PATTERN.test(userId)) {
    throw new OrderServiceError(
      401,
      'Invalid authenticated user identifier.',
    );
  }

  return new ObjectId(userId);
}

// Validate Seller IDs before performing any string operations.
function getValidatedSellerId(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !OBJECT_ID_PATTERN.test(value)
  ) {
    throw new OrderServiceError(
      409,
      'A Cart product contains invalid Seller information.',
    );
  }

  return value.toLowerCase();
}

function getCartProductIds(cart: unknown): string[] {
  if (!Array.isArray(cart) || cart.length === 0) {
    throw new OrderServiceError(
      400,
      'Your shopping cart is empty.',
    );
  }

  const uniqueProductIds = new Set<string>();

  for (const entry of cart) {
    if (!entry || typeof entry !== 'object') {
      throw new OrderServiceError(
        409,
        'Your cart contains invalid product information.',
      );
    }

    const productId = (
      entry as { productId?: unknown }
    ).productId;

    if (
      typeof productId !== 'string' ||
      !OBJECT_ID_PATTERN.test(productId)
    ) {
      throw new OrderServiceError(
        409,
        'Your cart contains an invalid product identifier. Please refresh your cart.',
      );
    }

    uniqueProductIds.add(productId.toLowerCase());
  }

  return Array.from(uniqueProductIds).sort();
}

function createCartFingerprint(
  productIds: string[],
): string {
  return createHash('sha256')
    .update(productIds.join(':'))
    .digest('hex');
}

function moneyToCents(
  value: number,
  fieldName: string,
): number {
  if (
    !Number.isFinite(value) ||
    value <= 0
  ) {
    throw new OrderServiceError(
      500,
      `A product contains an invalid ${fieldName}.`,
    );
  }

  const cents = Math.round(
    (value + Number.EPSILON) * 100,
  );

  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new OrderServiceError(
      500,
      `A product contains an invalid ${fieldName}.`,
    );
  }

  return cents;
}

function centsToMoney(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function generateOrderNumber(): string {
  const date = new Date()
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');

  const randomPart = randomBytes(5)
    .toString('hex')
    .toUpperCase();

  return `PM-${date}-${randomPart}`;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    error instanceof MongoServerError &&
    error.code === 11000
  );
}

function createOrderItem(
  product: StoredOrderProduct,
): {
  item: OrderItemDocument;
  lineTotalCents: number;
  commissionCents: number;
  sellerEarningsCents: number;
} {
  const regularPriceCents = moneyToCents(
    product.regularPrice,
    'regular price',
  );

  const discountPrice =
    product.discountPrice ?? null;

  const discountPriceCents =
    discountPrice === null
      ? null
      : moneyToCents(discountPrice, 'discount price');

  if (
    discountPriceCents !== null &&
    discountPriceCents >= regularPriceCents
  ) {
    throw new OrderServiceError(
      500,
      'A product contains an invalid discount price.',
    );
  }

  const unitPriceCents =
    discountPriceCents ?? regularPriceCents;

  // Quantity is one in the current Cart implementation.
  const quantity = 1 as const;

  const lineTotalCents =
    unitPriceCents * quantity;

  // Platform commission is calculated in integer cents.
  const commissionCents = Math.round(
    (
      lineTotalCents *
      PLATFORM_COMMISSION_RATE_BPS
    ) / BASIS_POINTS_DENOMINATOR,
  );

  const sellerEarningsCents =
    lineTotalCents - commissionCents;

  const sellerId = getValidatedSellerId(
    product.sellerId,
  );

  if (!product.sellerName?.trim()) {
    throw new OrderServiceError(
      500,
      'A product contains invalid Seller information.',
    );
  }

  if (
    !product.file?.storageKey ||
    !product.file.originalName ||
    !product.file.contentType ||
    !Number.isSafeInteger(product.file.sizeBytes) ||
    product.file.sizeBytes <= 0
  ) {
    throw new OrderServiceError(
      500,
      'A product contains invalid private file information.',
    );
  }

  const item: OrderItemDocument = {
    productId: product._id.toHexString(),

    productName: product.name,

    category: product.category,

    shortDescription: product.shortDescription,

    thumbnailUrl: product.thumbnailUrl,

    fileType: product.fileType,

    // Private storage information is retained for
    // future purchase-authorized download operations.
    file: {
      storageKey: product.file.storageKey,
      originalName: product.file.originalName,
      contentType: product.file.contentType,
      sizeBytes: product.file.sizeBytes,
    },

    seller: {
      sellerId,
      sellerName: product.sellerName.trim(),
    },

    quantity,

    regularUnitPrice: centsToMoney(
      regularPriceCents,
    ),

    discountUnitPrice:
      discountPriceCents === null
        ? null
        : centsToMoney(discountPriceCents),

    unitPrice: centsToMoney(unitPriceCents),

    lineTotal: centsToMoney(lineTotalCents),

    commissionRateBasisPoints:
      PLATFORM_COMMISSION_RATE_BPS,

    platformCommission: centsToMoney(
      commissionCents,
    ),

    sellerEarnings: centsToMoney(
      sellerEarningsCents,
    ),
  };

  return {
    item,
    lineTotalCents,
    commissionCents,
    sellerEarningsCents,
  };
}

async function findExistingOrder(
  buyerId: string,
  idempotencyKey: string,
  cartFingerprint?: string,
) {
  const existingByKey = await orders.findOne({
    'buyer.userId': buyerId,
    idempotencyKey,
  });

  if (existingByKey) {
    return existingByKey;
  }

  if (!cartFingerprint) {
    return null;
  }

  return orders.findOne({
    'buyer.userId': buyerId,
    cartFingerprint,
    orderStatus: 'pending_payment',
    expiresAt: {
      $gt: new Date(),
    },
  });
}

// Mark expired pending Orders without deleting their history.
// A scheduled Server task will call this function later.
export async function expirePendingOrders(
  now: Date = new Date(),
): Promise<number> {
  const result = await orders.updateMany(
    {
      orderStatus: 'pending_payment',
      expiresAt: {
        $lte: now,
      },
    },
    {
      $set: {
        orderStatus: 'expired',
        updatedAt: now,
      },
    },
  );

  return result.modifiedCount;
}

// Create one Order from the authenticated Buyer's Cart.
export async function createOrder(
  userId: string,
  input: CreateOrderInput,
): Promise<{
  order: OrderDocument;
  created: boolean;
}> {
  const buyerObjectId = getBuyerObjectId(userId);

  const buyerId = buyerObjectId.toHexString();

  // Check for unresolved payment reviews before returning
  // an existing Order through the idempotency fast path.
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
    throw new OrderServiceError(
      409,
      'Your previous payment is still under review. New Checkout is temporarily unavailable until that review is resolved.',
    );
  }

  // Fast path for a repeated idempotency request.
  const existingByKey = await findExistingOrder(
    buyerId,
    input.idempotencyKey,
  );

  if (existingByKey) {
    return {
      order: existingByKey,
      created: false,
    };
  }

  const session = mongoClient.startSession();

  let cartFingerprint: string | undefined;

  try {
    try {
      const result = await session.withTransaction(
        async () => {
          const now = new Date();

          // Check the idempotency key again inside
          // the transaction to handle concurrent requests.
          const existingByTransactionKey =
            await orders.findOne(
              {
                'buyer.userId': buyerId,
                idempotencyKey: input.idempotencyKey,
              },
              { session },
            );

          if (existingByTransactionKey) {
            return {
              order: existingByTransactionKey,
              created: false,
            };
          }

          // Retrieve the authenticated Buyer's database record.
          const buyerUser = await users.findOne(
            {
              _id: buyerObjectId,
            },
            {
              session,
              projection: {
                name: 1,
                email: 1,
                role: 1,
                accountStatus: 1,
                cart: 1,
              },
            },
          );

          if (!buyerUser) {
            throw new OrderServiceError(
              404,
              'Buyer account was not found.',
            );
          }

          if (buyerUser.role !== 'buyer') {
            throw new OrderServiceError(
              403,
              'Only Buyer accounts can place Orders.',
            );
          }

          if (buyerUser.accountStatus !== 'active') {
            throw new OrderServiceError(
              403,
              'Your account is not active.',
            );
          }

          if (
            typeof buyerUser.name !== 'string' ||
            !buyerUser.name.trim() ||
            typeof buyerUser.email !== 'string' ||
            !buyerUser.email.trim()
          ) {
            throw new OrderServiceError(
              400,
              'Your account profile is incomplete.',
            );
          }

          const productIds = getCartProductIds(
            buyerUser.cart,
          );

          cartFingerprint =
            createCartFingerprint(productIds);

          // Do not allow another Checkout while any previous
          // Payment for this Buyer is awaiting manual review.
          const unresolvedPaymentReview = await orders.findOne(
            {
              'buyer.userId': buyerId,
              paymentStatus: 'review_required',
            },
            {
              session,
              projection: {
                orderNumber: 1,
              },
            },
          );

          if (unresolvedPaymentReview) {
            throw new OrderServiceError(
              409,
              'Your previous payment is still under review. New Checkout is temporarily unavailable until that review is resolved.',
            );
          }

          // Expire previous pending Orders and their
          // unfinished Payment Attempts in this transaction.
          await expirePendingOrdersForCart(
            buyerId,
            cartFingerprint,
            now,
            session,
          );

          // Reuse a still-active Order from the same Cart.
          const existingPendingOrder =
            await orders.findOne(
              {
                'buyer.userId': buyerId,
                cartFingerprint,
                orderStatus: 'pending_payment',
                expiresAt: {
                  $gt: now,
                },
              },
              { session },
            );

          if (existingPendingOrder) {
            return {
              order: existingPendingOrder,
              created: false,
            };
          }

          const productObjectIds = productIds.map(
            (productId) => new ObjectId(productId),
          );

          const approvedProducts = await products
            .find(
              {
                _id: {
                  $in: productObjectIds,
                },
                status: 'approved',
              },
              { session },
            )
            .toArray();

          if (
            approvedProducts.length !==
            productObjectIds.length
          ) {
            throw new OrderServiceError(
              409,
              'One or more Cart products are no longer available. Please refresh your Cart.',
            );
          }

          // Write to each Product inside this Order transaction.
          // Archive, Edit and Admin Removal also update the same Product
          // document. MongoDB therefore detects concurrent lifecycle
          // changes and prevents an Order from using a stale approved state.
          for (const approvedProduct of approvedProducts) {
            const guard = await products.updateOne(
              {
                _id: approvedProduct._id,
                status: 'approved',
              },
              {
                $inc: {
                  checkoutGuardVersion: 1,
                },
              },
              { session },
            );

            if (guard.modifiedCount !== 1) {
              throw new OrderServiceError(
                409,
                'A Cart product changed while Checkout was being prepared. Please refresh your Cart.',
              );
            }
          }

          const productMap = new Map(
            approvedProducts.map((product) => [
              product._id.toHexString(),
              product,
            ]),
          );

          const selectedProducts = productIds.map(
            (productId) => {
              const product = productMap.get(productId);

              if (!product) {
                throw new OrderServiceError(
                  409,
                  'A Cart product is no longer available.',
                );
              }

              return product;
            },
          );

          // Validate every Seller ID before using it.
          // Also prevent Buyers from purchasing their own Products.
          const sellerIds = Array.from(
            new Set(
              selectedProducts.map((product) => {
                const sellerId = getValidatedSellerId(
                  product.sellerId,
                );

                if (sellerId === buyerId) {
                  throw new OrderServiceError(
                    403,
                    'You cannot purchase your own products.',
                  );
                }

                return sellerId;
              }),
            ),
          );

          const sellerObjectIds = sellerIds.map(
            (sellerId) => new ObjectId(sellerId),
          );

          const sellerAccounts = await users
            .find(
              {
                _id: {
                  $in: sellerObjectIds,
                },
              },
              {
                session,
                projection: {
                  role: 1,
                  accountStatus: 1,
                },
              },
            )
            .toArray();

          const validSellerIds = new Set(
            sellerAccounts
              .filter(
                (seller) =>
                  seller.role === 'seller' &&
                  seller.accountStatus === 'active',
              )
              .map((seller) => seller._id.toHexString()),
          );

          if (
            sellerIds.some(
              (sellerId) => !validSellerIds.has(sellerId),
            )
          ) {
            throw new OrderServiceError(
              409,
              'One or more Sellers are no longer available.',
            );
          }

          // Generate Order item snapshots and calculate
          // monetary values using integer cents.
          const orderItems: OrderItemDocument[] = [];

          let subtotalCents = 0;
          let platformCommissionCents = 0;
          let sellerEarningsCents = 0;

          for (const product of selectedProducts) {
            const calculated = createOrderItem(product);

            orderItems.push(calculated.item);

            subtotalCents += calculated.lineTotalCents;

            platformCommissionCents +=
              calculated.commissionCents;

            sellerEarningsCents +=
              calculated.sellerEarningsCents;
          }

          if (
            !Number.isSafeInteger(subtotalCents) ||
            !Number.isSafeInteger(platformCommissionCents) ||
            !Number.isSafeInteger(sellerEarningsCents)
          ) {
            throw new OrderServiceError(
              400,
              'The Order total exceeds the supported amount.',
            );
          }

          const buyerSnapshot: OrderBuyerSnapshot = {
            userId: buyerId,
            name: buyerUser.name.trim(),
            email: buyerUser.email.trim().toLowerCase(),
          };

          const expiresAt = new Date(
            now.getTime() + ORDER_EXPIRATION_MS,
          );

          const order: OrderDocument = {
            _id: new ObjectId(),

            orderNumber: generateOrderNumber(),

            buyer: buyerSnapshot,

            items: orderItems,

            itemCount: orderItems.length,

            currency: ORDER_CURRENCY,

            subtotal: centsToMoney(subtotalCents),

            platformCommission: centsToMoney(
              platformCommissionCents,
            ),

            sellerEarnings: centsToMoney(
              sellerEarningsCents,
            ),

            total: centsToMoney(subtotalCents),

            orderStatus: 'pending_payment',

            paymentStatus: 'pending',

            payment: {
              provider: null,
              transactionId: null,
              paidAt: null,
            },

            idempotencyKey: input.idempotencyKey,

            cartFingerprint,

            createdAt: now,

            updatedAt: now,

            expiresAt,
          };

          await orders.insertOne(order, { session });

          // Cart is intentionally preserved until
          // a verified payment succeeds in a future phase.
          //
          // Product totalSales is also not incremented yet.

          return {
            order,
            created: true,
          };
        },
        {
          readPreference: 'primary',
          readConcern: {
            level: 'snapshot',
          },
          writeConcern: {
            w: 'majority',
          },
        },
      );

      if (!result) {
        throw new Error(
          'Order transaction completed without a result.',
        );
      }

      return result;
    } catch (error) {
      // Recover from concurrent requests that hit unique indexes.
      if (isDuplicateKeyError(error)) {
        const existingOrder = await findExistingOrder(
          buyerId,
          input.idempotencyKey,
          cartFingerprint,
        );

        if (existingOrder) {
          return {
            order: existingOrder,
            created: false,
          };
        }

        throw new OrderServiceError(
          409,
          'This Checkout is already being processed. Please refresh your Cart and try again.',
        );
      }

      throw error;
    }
  } finally {
    await session.endSession();
  }
}
