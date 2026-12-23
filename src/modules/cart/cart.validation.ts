import { z } from 'zod';

// A cart can contain only a valid MongoDB Product ObjectId.
const productIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid product identifier.');

export const addCartItemSchema = z
  .object({
    productId: productIdSchema,
  })
  .strict();

export const cartItemParamsSchema = z
  .object({
    productId: productIdSchema,
  })
  .strict();

export type AddCartItemInput = z.infer<
  typeof addCartItemSchema
>;

export type CartItemParams = z.infer<
  typeof cartItemParamsSchema
>;
