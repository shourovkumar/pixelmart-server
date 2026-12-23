import { z } from 'zod';

import { PRODUCT_CATEGORIES } from './product.constants.js';

export const PUBLIC_PRODUCT_SORT_OPTIONS = [
  'newest',
  'popular',
  'price-low',
  'price-high',
] as const;

export const listPublicProductsSchema = z
  .object({
    search: z.string().trim().max(100).optional(),

    category: z.enum(PRODUCT_CATEGORIES).optional(),

    sort: z.enum(PUBLIC_PRODUCT_SORT_OPTIONS).default('newest'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();

// Validate the public Product Details URL parameter.
export const getPublicProductParamsSchema = z
  .object({
    productId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid product identifier.'),
  })
  .strict();

export type PublicProductSort =
  (typeof PUBLIC_PRODUCT_SORT_OPTIONS)[number];

export type ListPublicProductsInput = z.infer<
  typeof listPublicProductsSchema
>;

export type GetPublicProductParams = z.infer<
  typeof getPublicProductParamsSchema
>;
