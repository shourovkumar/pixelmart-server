import { z } from 'zod';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export const paymentReviewParamsSchema = z
  .object({
    attemptId: z.string().regex(OBJECT_ID_PATTERN, 'Invalid Payment Attempt identifier.'),
  })
  .strict();

export const listPaymentReviewsSchema = z
  .object({
    status: z.enum(['review_required', 'all']).default('review_required'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(20),

    search: z.string().trim().max(100).optional(),
  })
  .strict();

// Every manual verification must include its method
// and a meaningful explanation for the audit history.
export const recordManualVerificationSchema = z
  .object({
    verificationMethod: z.enum([
      'gateway_portal',
      'merchant_support',
      'buyer_confirmation',
      'other',
    ]),

    note: z
      .string()
      .trim()
      .min(20, 'Verification note must contain at least 20 characters.')
      .max(1000, 'Verification note cannot exceed 1000 characters.'),
  })
  .strict();

// Fulfillment requires an explicit confirmation and
// an explanation that will be retained in the audit log.
export const fulfillPaymentReviewSchema = z
  .object({
    confirmation: z.literal(true),

    note: z
      .string()
      .trim()
      .min(20, 'Fulfillment note must contain at least 20 characters.')
      .max(1000, 'Fulfillment note cannot exceed 1000 characters.'),
  })
  .strict();

export type ListPaymentReviewsInput = z.infer<typeof listPaymentReviewsSchema>;

export type RecordManualVerificationInput = z.infer<typeof recordManualVerificationSchema>;

export type FulfillPaymentReviewInput = z.infer<typeof fulfillPaymentReviewSchema>;
