import type { Document, ObjectId } from 'mongodb';

export const PAYMENT_REFUND_STATUSES = [
  'initiating',
  'processing',
  'refunded',
  'failed',
  'needs_review',
] as const;

export type PaymentRefundStatus = (typeof PAYMENT_REFUND_STATUSES)[number];

export interface PaymentRefundDocument extends Document {
  _id: ObjectId;
  attemptId: ObjectId;
  orderId: ObjectId;
  buyerId: string;
  originalTransactionId: string;
  bankTransactionId: string;
  refundTransactionId: string;
  idempotencyKey: string;
  refundReferenceId: string | null;
  amount: number;
  currency: 'USD';
  reason: string;
  status: PaymentRefundStatus;
  gatewayStatus: string | null;
  errorReason: string | null;
  initiatedBy: string;
  activeAttemptId: ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
  initiatedAt: Date | null;
  completedAt: Date | null;
}
