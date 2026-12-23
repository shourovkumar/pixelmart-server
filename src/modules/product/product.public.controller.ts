import type { NextFunction, Request, Response } from 'express';

import {
  getPublicProduct,
  listPublicProducts,
  PublicProductServiceError,
} from './product.public.service.js';

import {
  getPublicProductParamsSchema,
  listPublicProductsSchema,
} from './product.public.validation.js';

// GET /api/products
// Return approved products for marketplace listing.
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

// GET /api/products/:productId
// Return complete public details for one approved product.
export async function getPublicProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = getPublicProductParamsSchema.safeParse(
    request.params,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product identifier.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const product = await getPublicProduct(
      parsed.data.productId,
    );

    response.status(200).json({
      success: true,
      message: 'Product details retrieved successfully.',
      data: {
        product,
      },
    });
  } catch (error) {
    if (error instanceof PublicProductServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
