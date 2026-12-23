import type { NextFunction, Request, Response } from 'express';

import { listPublicProducts } from './product.public.service.js';

import {
  listPublicProductsSchema,
} from './product.public.validation.js';

export async function listPublicProductsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listPublicProductsSchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid marketplace product filters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await listPublicProducts(parsed.data);

    response.status(200).json({
      success: true,
      message: 'Marketplace products retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
