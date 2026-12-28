import { z } from 'zod';

export const getPublicCreatorParamsSchema = z.object({
  creatorId: z.string().trim()
    .regex(/^[a-f\d]{24}$/i, 'Invalid creator identifier.')
    .transform(value => value.toLowerCase()),
}).strict();

export const showcaseListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(20).default(6),
});

export type ShowcaseListQuery = z.infer<typeof showcaseListQuerySchema>;
