import { z } from 'zod';

export const listSellerProductsSchema = z
  .object({
    status: z
      .enum(['pending', 'approved', 'rejected', 'archived', 'all'])
      .default('all'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(10),

    search: z.string().trim().max(100).optional(),

    category: z.string().trim().max(60).optional(),
  })
  .strict();

export type ListSellerProductsInput = z.infer<
  typeof listSellerProductsSchema
>;
