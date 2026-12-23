import type { NextFunction, Request, Response } from 'express';

import {
  AdminProductServiceError,
  approveAdminProduct,
  archiveAdminProduct,
  getAdminProduct,
  listAdminProducts,
  rejectAdminProduct,
} from './product.admin.service.js';

import {
  adminProductParamsSchema,
  listAdminProductsSchema,
  rejectProductSchema,
} from './product.admin.validation.js';

export async function listAdminProductsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listAdminProductsSchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product query parameters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await listAdminProducts(parsed.data);

    response.status(200).json({
      success: true,
      message: 'Products retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function getAdminProductController(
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
    const result = await getAdminProduct(parsed.data.productId);

    response.status(200).json({
      success: true,
      message: 'Product details retrieved successfully.',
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

export async function approveAdminProductController(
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
    const admin = response.locals.authUser;

    const result = await approveAdminProduct(
      admin.id,
      parsed.data.productId,
    );

    response.status(200).json({
      success: true,
      message: 'Product approved successfully.',
      data: {
        product: result,
      },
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

export async function rejectAdminProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsedParams = adminProductParamsSchema.safeParse(request.params);

  const parsedBody = rejectProductSchema.safeParse(request.body);

  if (!parsedParams.success || !parsedBody.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product rejection information.',
      errors: {
        params: parsedParams.success
          ? undefined
          : parsedParams.error.flatten(),

        body: parsedBody.success
          ? undefined
          : parsedBody.error.flatten(),
      },
    });

    return;
  }

  try {
    const admin = response.locals.authUser;

    const result = await rejectAdminProduct(
      admin.id,
      parsedParams.data.productId,
      parsedBody.data,
    );

    response.status(200).json({
      success: true,
      message: 'Product rejected successfully.',
      data: {
        product: result,
      },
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

// Archive an approved or rejected product.
export async function archiveAdminProductController(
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
    const result = await archiveAdminProduct(
      parsed.data.productId,
    );

    response.status(200).json({
      success: true,
      message: 'Product archived successfully.',
      data: {
        product: result,
      },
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
