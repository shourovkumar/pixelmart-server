import type { NextFunction, Request, Response } from 'express';

import { AdminProductServiceError } from './product.admin.service.js';
import { deleteAdminProduct } from './product.admin.delete.service.js';
import { adminProductParamsSchema } from './product.admin.validation.js';

export async function deleteAdminProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = adminProductParamsSchema.safeParse(request.params);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product identifier.',
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const result = await deleteAdminProduct(parsed.data.productId);

    response.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error instanceof AdminProductServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }

    next(error);
  }
}
