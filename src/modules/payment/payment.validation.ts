import { z } from 'zod';

export const createPaymentSessionSchema = z
  .object({
    orderId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid Order identifier.'),

    billingDetails: z
      .object({
        phone: z.string().trim().min(6).max(20),

        addressLine1: z.string().trim().min(3).max(100),

        addressLine2: z
          .string()
          .trim()
          .max(100)
          .nullable()
          .optional(),

        city: z.string().trim().min(2).max(50),

        postalCode: z.string().trim().min(2).max(20),

        country: z.string().trim().min(2).max(56),
      })
      .strict(),
  })
  .strict();

export type CreatePaymentSessionInput = z.infer<
  typeof createPaymentSessionSchema
>;
