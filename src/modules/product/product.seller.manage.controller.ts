import type { NextFunction, Request, Response } from 'express';

import {
  SellerProductManagementError,
  archiveSellerProduct,
  updateSellerProduct,
} from './product.seller.manage.service.js';

import {
  sellerProductParamsSchema,
  updateSellerProductSchema,
} from './product.seller.manage.validation.js';

function handleSellerProductError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof SellerProductManagementError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }

  next(error);
}

export async function updateSellerProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = sellerProductParamsSchema.safeParse(request.params);
  const body = updateSellerProductSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product update information.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const user = response.locals.authUser;

    const product = await updateSellerProduct(
      user.id,
      params.data.productId,
      body.data,
    );

    response.status(200).json({
      success: true,
      message: 'Product updated successfully.',
      data: { product },
    });
  } catch (error) {
    handleSellerProductError(error, response, next);
  }
}

export async function archiveSellerProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = sellerProductParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product identifier.',
      errors: params.error.flatten(),
    });
    return;
  }

  try {
    const user = response.locals.authUser;

    const result = await archiveSellerProduct(
      user.id,
      params.data.productId,
    );

    response.status(200).json({
      success: true,
      message: result.changed
        ? 'Product archived successfully.'
        : 'Product was already archived.',
      data: result,
    });
  } catch (error) {
    handleSellerProductError(error, response, next);
  }
}
