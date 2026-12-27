import type { Document, ObjectId } from 'mongodb';

export const PAYMENT_ATTEMPT_STATUSES = [
  'initiating',
  'pending',
  'paid',
  'refunded',
  'failed',
  'cancelled',
  'expired',
  'review_required',
] as const;

export type PaymentAttemptStatus = (typeof PAYMENT_ATTEMPT_STATUSES)[number];

export interface PaymentBillingDetails {
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postalCode: string;
  country: string;
}

export interface PaymentAttemptDocument extends Document {
  _id: ObjectId;

  orderId: ObjectId;

  orderNumber: string;

  buyerId: string;

  provider: 'sslcommerz';

  transactionId: string;

  gatewaySessionKey: string | null;

  gatewayPageUrl: string | null;

  amount: number;

  currency: 'USD';

  status: PaymentAttemptStatus;

  billingDetails: PaymentBillingDetails;

  validationId: string | null;

  bankTransactionId: string | null;

  gatewayStatus: string | null;

  riskLevel: 0 | 1 | null;

  failureReason: string | null;

  // Present while the Order has an active or restricted
  // Payment Attempt. A unique partial index prevents
  // another Attempt from being created for that Order.
  activeOrderKey: string | null;

  createdAt: Date;

  updatedAt: Date;

  expiresAt: Date;

  paidAt: Date | null;
}
