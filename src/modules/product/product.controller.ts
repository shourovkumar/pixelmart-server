import type { NextFunction, Request, Response } from 'express';

import { createProductUploadIntent } from './product.service.js';
import { uploadIntentSchema } from './product.validation.js';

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

    const result = await createProductUploadIntent(authenticatedUser.id, parsed.data);

    response.status(201).json({
      success: true,
      message: 'Product upload permission created successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
