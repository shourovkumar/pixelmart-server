import type { NextFunction, Request, Response } from 'express';

import { z } from 'zod';

import {
  getSellerDashboardOverview,
  getSellerSalesHistory,
  SellerDashboardServiceError,
} from './dashboard.seller.service.js';

const salesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

function getSellerId(response: Response): string | null {
  const authUser = response.locals.authUser as
    | {
        id?: unknown;
      }
    | undefined;

  return typeof authUser?.id === 'string' ? authUser.id : null;
}

function handleSellerDashboardError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof SellerDashboardServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

// GET /api/dashboard/seller/overview
export async function getSellerDashboardOverviewController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const sellerId = getSellerId(response);

    if (!sellerId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });

      return;
    }

    const data = await getSellerDashboardOverview(sellerId);

    response.status(200).json({
      success: true,
      message: 'Seller dashboard overview retrieved successfully.',
      data,
    });
  } catch (error) {
    handleSellerDashboardError(error, response, next);
  }
}

// GET /api/dashboard/seller/sales?page=1&limit=10
export async function getSellerSalesHistoryController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const sellerId = getSellerId(response);

    if (!sellerId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });

      return;
    }

    const query = salesQuerySchema.safeParse(request.query);

    if (!query.success) {
      response.status(400).json({
        success: false,
        message: 'Invalid sales pagination parameters.',
        errors: query.error.flatten(),
      });

      return;
    }

    const data = await getSellerSalesHistory(
      sellerId,
      query.data.page,
      query.data.limit,
    );

    response.status(200).json({
      success: true,
      message: 'Seller sales history retrieved successfully.',
      data,
    });
  } catch (error) {
    handleSellerDashboardError(error, response, next);
  }
}
