import { z } from 'zod';

import {
  ALLOWED_PRODUCT_FILE_EXTENSIONS,
  PRODUCT_CATEGORIES,
} from './product.constants.js';

export const PUBLIC_PRODUCT_SORT_OPTIONS = [
  'newest',
  'popular',
  'price-low',
  'price-high',
] as const;

export const listPublicProductsSchema = z
  .object({
    search: z.string().trim().max(100).optional(),

    sellerId: z
      .string()
      .trim()
      .regex(/^[a-f\d]{24}$/i, 'Invalid seller identifier.')
      .transform((value) => value.toLowerCase())
      .optional(),

    category: z.enum(PRODUCT_CATEGORIES).optional(),

    fileType: z.enum(ALLOWED_PRODUCT_FILE_EXTENSIONS).optional(),

    minPrice: z.coerce.number().finite().min(0).max(1000000).optional(),

    maxPrice: z.coerce.number().finite().min(0).max(1000000).optional(),

    minRating: z.coerce.number().finite().min(0).max(5).optional(),

    sort: z.enum(PUBLIC_PRODUCT_SORT_OPTIONS).default('newest'),

    page: z.coerce.number().int().min(1).default(1),

    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict()
  .superRefine((data, context) => {
    if (
      data.minPrice !== undefined &&
      data.maxPrice !== undefined &&
      data.minPrice > data.maxPrice
    ) {
      context.addIssue({
        code: 'custom',
        path: ['maxPrice'],
        message: 'Maximum price must be greater than or equal to minimum price.',
      });
    }
  });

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
