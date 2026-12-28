import { z } from 'zod';

import { PRODUCT_CATEGORIES } from './product.constants.js';

export const sellerProductParamsSchema = z.object({
  productId: z.string().regex(
    /^[a-f\d]{24}$/i,
    'Invalid product identifier.',
  ),
}).strict();

export const updateSellerProductSchema = z.object({
  name: z.string().trim().min(3).max(100),

  category: z.enum(PRODUCT_CATEGORIES),

  shortDescription: z.string().trim().min(10).max(200),

  description: z.string().trim().min(20).max(10000),

  thumbnailUrl: z.string().url(),

  previewImages: z.array(z.string().url()).max(8),

  regularPrice: z.number().finite().positive().max(1000000),

  discountPrice: z.number().finite().positive().max(1000000).optional(),

  tags: z.array(z.string().trim().min(1).max(30)).max(10),
}).strict().superRefine((data, context) => {
  if (
    data.discountPrice !== undefined &&
    data.discountPrice >= data.regularPrice
  ) {
    context.addIssue({
      code: 'custom',
      path: ['discountPrice'],
      message: 'Discount price must be lower than regular price.',
    });
  }

  if (data.tags.length !== new Set(data.tags).size) {
    context.addIssue({
      code: 'custom',
      path: ['tags'],
      message: 'Duplicate tags are not allowed.',
    });
  }
});

export type UpdateSellerProductInput = z.infer<
  typeof updateSellerProductSchema
>;
