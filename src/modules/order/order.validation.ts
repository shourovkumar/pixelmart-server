import { z } from 'zod';

import {
  DEFAULT_ORDER_LIMIT,
  DEFAULT_ORDER_PAGE,
  MAX_ORDER_LIMIT,
} from './order.constants.js';

// Buyer sends only an idempotency key.
// Product IDs and prices are always retrieved
// and verified by the backend.
export const createOrderSchema = z
  .object({
    idempotencyKey: z.string().uuid(),
  })
  .strict();

// Pagination for the authenticated Buyer's Order History.
export const listMyOrdersSchema = z
  .object({
    page: z.coerce
      .number()
      .int()
      .min(1)
      .default(DEFAULT_ORDER_PAGE),

    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_ORDER_LIMIT)
      .default(DEFAULT_ORDER_LIMIT),
  })
  .strict();

export const orderIdParamsSchema = z
  .object({
    orderId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid Order identifier.'),
  })
  .strict();

export type CreateOrderInput = z.infer<
  typeof createOrderSchema
>;

export type ListMyOrdersInput = z.infer<
  typeof listMyOrdersSchema
>;

export type OrderIdParams = z.infer<
  typeof orderIdParamsSchema
>;
