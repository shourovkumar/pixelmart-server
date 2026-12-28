import { z } from 'zod';

export const showcaseListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(20).default(6),
});

export type ShowcaseListQuery = z.infer<typeof showcaseListQuerySchema>;
