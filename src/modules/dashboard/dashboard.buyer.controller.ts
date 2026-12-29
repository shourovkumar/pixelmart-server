import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  BuyerDashboardServiceError,
  getBuyerDashboardOverview,
} from './dashboard.buyer.service.js';

function getBuyerId(response: Response): string | null {
  const authUser = response.locals.authUser as
    | {
        id?: unknown;
      }
    | undefined;

  return typeof authUser?.id === 'string'
    ? authUser.id
    : null;
}

export async function getBuyerDashboardOverviewController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const buyerId = getBuyerId(response);

    if (!buyerId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });

      return;
    }

    const data = await getBuyerDashboardOverview(buyerId);

    response.status(200).json({
      success: true,
      message: 'Buyer dashboard overview retrieved successfully.',
      data,
    });
  } catch (error) {
    if (error instanceof BuyerDashboardServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
