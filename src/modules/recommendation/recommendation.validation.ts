import { z } from 'zod';

export const productRecommendationSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(3, 'Please enter at least 3 characters.')
      .max(200, 'Your request cannot exceed 200 characters.'),
  })
  .strict();

export type ProductRecommendationInput = z.infer<
  typeof productRecommendationSchema
>;
