import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import { z } from 'zod';

import {
  BuyerOrderDownloadServiceError,
  createBuyerOrderProductDownloadLink,
} from './order.download.service.js';

const buyerDownloadParamsSchema = z
  .object({
    orderId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid Order identifier.'),

    productId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, 'Invalid Product identifier.'),
  })
  .strict();

function handleDownloadError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof BuyerOrderDownloadServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

// GET /api/orders/:orderId/items/:productId/download
// Generate a temporary private download URL after verifying
// ownership, Payment status, Order status and Product membership.
export async function downloadBuyerOrderProductController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = buyerDownloadParamsSchema.safeParse(
    request.params,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Order or Product identifier.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await createBuyerOrderProductDownloadLink(
      authenticatedUser.id as string,
      parsed.data.orderId,
      parsed.data.productId,
    );

    response.setHeader(
      'Cache-Control',
      'private, no-store, max-age=0',
    );

    response.setHeader(
      'Pragma',
      'no-cache',
    );

    response.setHeader(
      'Referrer-Policy',
      'no-referrer',
    );

    response.status(200).json({
      success: true,
      message: 'Your private Product download link was generated successfully.',
      data: result,
    });
  } catch (error) {
    handleDownloadError(error, response, next);
  }
}
