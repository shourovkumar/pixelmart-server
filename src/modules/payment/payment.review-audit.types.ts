import type { Document, ObjectId } from 'mongodb';

export const PAYMENT_REVIEW_AUDIT_ACTIONS = [
  'review_revalidated',
  'manual_verification_recorded',
  'order_fulfilled',
  'refund_initiated',
  'refund_status_checked',
  'refund_completed',
  'refund_failed',
  'review_note_added',
  'pending_gateway_hold',
  'pending_gateway_hold_released',
  'gateway_callback_recovered',
] as const;

export type PaymentReviewAuditAction = (typeof PAYMENT_REVIEW_AUDIT_ACTIONS)[number];

export interface PaymentReviewAuditDocument extends Document {
  _id: ObjectId;

  attemptId: ObjectId;

  orderId: ObjectId;

  transactionId: string;

  // Admin account responsible for the action.
  adminId: string;

  action: PaymentReviewAuditAction;

  // Human-readable reason or explanation.
  note: string | null;

  // Store only relevant gateway verification metadata.
  // Never store Store Password or raw card information.
  gatewayStatus: string | null;

  validationId: string | null;

  riskLevel: 0 | 1 | null;

  // Refund tracking information.
  refundReferenceId: string | null;

  refundTransactionId: string | null;

  createdAt: Date;
}
