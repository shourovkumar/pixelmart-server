import type { NextFunction, Request, Response } from 'express';

import {
  getMySellerApplication,
  SellerApplicationServiceError,
  submitSellerApplication,
  updateMySellerStore,
} from './seller-application.service.js';

import {
  submitSellerApplicationSchema,
  updateSellerStoreSchema,
} from './seller-application.validation.js';

export async function submitSellerApplicationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = submitSellerApplicationSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Seller application information.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const application = await submitSellerApplication(authenticatedUser.id, parsed.data);

    response.status(201).json({
      success: true,
      message: 'Seller application submitted successfully.',
      data: {
        application,
      },
    });
  } catch (error) {
    if (error instanceof SellerApplicationServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}

export async function getMySellerApplicationController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authenticatedUser = response.locals.authUser;

    const result = await getMySellerApplication(authenticatedUser.id);

    response.status(200).json({
      success: true,
      message: 'Seller application status retrieved successfully.',
      data: result,
    });
  } catch (error) {
    if (error instanceof SellerApplicationServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}

export async function updateMySellerStoreController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = updateSellerStoreSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Seller store settings.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const store = await updateMySellerStore(
      authenticatedUser.id,
      parsed.data,
    );

    response.status(200).json({
      success: true,
      message: 'Your store settings were updated successfully.',
      data: { store },
    });
  } catch (error) {
    if (error instanceof SellerApplicationServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
