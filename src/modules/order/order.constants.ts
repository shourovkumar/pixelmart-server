export const PLATFORM_COMMISSION_RATE_BPS = 1000;

export const BASIS_POINTS_DENOMINATOR = 10000;

export const ORDER_CURRENCY = 'USD' as const;

// Pending checkout expires after 30 minutes.
export const ORDER_EXPIRATION_MINUTES = 30;

export const ORDER_EXPIRATION_MS = ORDER_EXPIRATION_MINUTES * 60 * 1000;

export const ORDER_STATUSES = [
  'pending_payment',
  'completed',
  'cancelled',
  'expired',
  'refunded',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'review_required',
  'refunded',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DEFAULT_ORDER_PAGE = 1;

export const DEFAULT_ORDER_LIMIT = 10;

export const MAX_ORDER_LIMIT = 50;
