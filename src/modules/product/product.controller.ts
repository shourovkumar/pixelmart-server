import type { NextFunction, Request, Response } from 'express';

import {
  createProduct,
  createProductUploadIntent,
  ProductServiceError,
} from './product.service.js';

import {
  createProductSchema,
  uploadIntentSchema,
} from './product.validation.js';

export async function createProductUploadIntentController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = uploadIntentSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product upload information.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await createProductUploadIntent(
      authenticatedUser.id,
      parsed.data,
    );

    response.status(201).json({
      success: true,
      message: 'Product upload permission created successfully.',
      data: result,
    });
  } catch (error) {
    if (error instanceof ProductServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}

export async function createProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = createProductSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product information.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await createProduct(
      authenticatedUser.id,
      authenticatedUser.name,
      parsed.data,
    );

    response.status(201).json({
      success: true,
      message: 'Product submitted successfully. Awaiting admin approval.',
      data: {
        product: result,
      },
    });
  } catch (error) {
    if (error instanceof ProductServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
