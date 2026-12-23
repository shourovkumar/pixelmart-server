import { z } from 'zod';

import {
  PRODUCT_CATEGORIES,
  PRODUCT_STATUSES,
} from './product.constants.js';

const ADMIN_PRODUCT_STATUSES = [
  ...PRODUCT_STATUSES,
  'all',
] as const;

export const listAdminProductsSchema = z
  .object({
    status: z.enum(ADMIN_PRODUCT_STATUSES).default('pending'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(20),

    search: z.string().trim().max(100).optional(),

    category: z.enum(PRODUCT_CATEGORIES).optional(),
  })
  .strict();

export const adminProductParamsSchema = z
  .object({
    productId: z.string().regex(
      /^[a-f\d]{24}$/i,
      'Invalid product identifier.',
    ),
  })
  .strict();

export const rejectProductSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(10, 'Rejection reason must contain at least 10 characters.')
      .max(500, 'Rejection reason cannot exceed 500 characters.'),
  })
  .strict();

export type ListAdminProductsInput = z.infer<
  typeof listAdminProductsSchema
>;

export type RejectProductInput = z.infer<typeof rejectProductSchema>;
