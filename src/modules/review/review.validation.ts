import { z } from 'zod';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export const reviewProductParamsSchema = z.object({
  productId: z.string().regex(OBJECT_ID_PATTERN, 'Invalid product identifier.'),
});

export const reviewItemParamsSchema = z.object({
  productId: z.string().regex(OBJECT_ID_PATTERN, 'Invalid product identifier.'),
  reviewId: z.string().uuid('Invalid review identifier.'),
});

export const createProductReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(10).max(1500),
});

export const updateProductReviewSchema = createProductReviewSchema;

export const listProductReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const listManagedReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  status: z.enum(['published', 'hidden']).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export const moderateProductReviewSchema = z.object({
  status: z.enum(['published', 'hidden']),
});

export type CreateProductReviewInput = z.infer<typeof createProductReviewSchema>;
export type ListProductReviewsInput = z.infer<typeof listProductReviewsQuerySchema>;
export type ListManagedReviewsInput = z.infer<typeof listManagedReviewsQuerySchema>;
export type ModerateProductReviewInput = z.infer<typeof moderateProductReviewSchema>;
