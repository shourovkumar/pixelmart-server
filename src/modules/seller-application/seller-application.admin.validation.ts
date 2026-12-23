import { z } from 'zod';

export const listSellerApplicationsSchema = z
  .object({
    status: z.enum(['pending', 'approved', 'rejected', 'all']).default('pending'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const sellerApplicationParamsSchema = z
  .object({
    userId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid user ID.'),
  })
  .strict();

export const rejectSellerApplicationSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(10, 'Rejection reason must contain at least 10 characters.')
      .max(500, 'Rejection reason cannot exceed 500 characters.'),
  })
  .strict();

export type ListSellerApplicationsInput = z.infer<typeof listSellerApplicationsSchema>;

export type RejectSellerApplicationInput = z.infer<typeof rejectSellerApplicationSchema>;
