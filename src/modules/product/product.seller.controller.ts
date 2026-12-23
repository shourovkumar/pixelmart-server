import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import { listSellerProducts } from './product.seller.service.js';

import {
  listSellerProductsSchema,
} from './product.seller.validation.js';

export async function getSellerProductsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listSellerProductsSchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product list filters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    // This ID comes from the verified Better Auth session.
    const authenticatedUser = response.locals.authUser;

    const result = await listSellerProducts(
      authenticatedUser.id,
      parsed.data,
    );

    response.status(200).json({
      success: true,
      message: 'Your products were retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
