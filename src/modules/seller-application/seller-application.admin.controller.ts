import type { NextFunction, Request, Response } from 'express';

import {
  AdminSellerApplicationError,
  approveSellerApplication,
  listSellerApplications,
  rejectSellerApplication,
} from './seller-application.admin.service.js';

import {
  listSellerApplicationsSchema,
  rejectSellerApplicationSchema,
  sellerApplicationParamsSchema,
} from './seller-application.admin.validation.js';

export async function listSellerApplicationsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listSellerApplicationsSchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid application query parameters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await listSellerApplications(parsed.data);

    response.status(200).json({
      success: true,
      message: 'Seller applications retrieved successfully.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function approveSellerApplicationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsedParams = sellerApplicationParamsSchema.safeParse(request.params);

  if (!parsedParams.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Seller application identifier.',
      errors: parsedParams.error.flatten(),
    });

    return;
  }

  try {
    const admin = response.locals.authUser;

    const result = await approveSellerApplication(admin.id, parsedParams.data.userId);

    response.status(200).json({
      success: true,
      message: 'Seller application approved successfully.',
      data: {
        application: result,
      },
    });
  } catch (error) {
    if (error instanceof AdminSellerApplicationError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}

export async function rejectSellerApplicationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsedParams = sellerApplicationParamsSchema.safeParse(request.params);

  const parsedBody = rejectSellerApplicationSchema.safeParse(request.body);

  if (!parsedParams.success || !parsedBody.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Seller application rejection information.',
      errors: {
        params: parsedParams.success ? undefined : parsedParams.error.flatten(),

        body: parsedBody.success ? undefined : parsedBody.error.flatten(),
      },
    });

    return;
  }

  try {
    const admin = response.locals.authUser;

    const result = await rejectSellerApplication(
      admin.id,
      parsedParams.data.userId,
      parsedBody.data,
    );

    response.status(200).json({
      success: true,
      message: 'Seller application rejected successfully.',
      data: {
        application: result,
      },
    });
  } catch (error) {
    if (error instanceof AdminSellerApplicationError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
