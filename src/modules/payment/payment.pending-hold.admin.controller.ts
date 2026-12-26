import type { NextFunction, Request, Response } from 'express';

import { z } from 'zod';

import { PaymentGatewayError } from './payment.gateway.service.js';

import {
  PendingPaymentHoldAdminServiceError,
  holdExpiredPendingPayment,
  releaseFailedPendingPaymentHold,
} from './payment.pending-hold.admin.service.js';

import { paymentReviewParamsSchema } from './payment.admin.validation.js';

const pendingHoldActionSchema = z
  .object({
    confirmation: z.literal(true),
    note: z.string().trim().min(20).max(1000),
  })
  .strict();

function getAdminId(response: Response): string {
  const admin = response.locals.authUser;
  return typeof admin?.id === 'string' ? admin.id : '';
}

function handleError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (
    error instanceof PendingPaymentHoldAdminServiceError ||
    error instanceof PaymentGatewayError
  ) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }

  next(error);
}

// POST /api/admin/payments/reviews/:attemptId/gateway-hold
export async function holdExpiredPendingPaymentController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);
  const body = pendingHoldActionSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Gateway Hold request.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const result = await holdExpiredPendingPayment(
      params.data.attemptId,
      getAdminId(response),
      body.data.note,
    );

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      message: 'The Order was placed on Payment Review Hold.',
      data: result,
    });
  } catch (error) {
    handleError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/gateway-hold/release
export async function releaseFailedPendingPaymentHoldController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);
  const body = pendingHoldActionSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Gateway Hold Release request.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const result = await releaseFailedPendingPaymentHold(
      params.data.attemptId,
      getAdminId(response),
      body.data.note,
    );

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      message: 'The Payment Hold was safely released after Gateway failure confirmation.',
      data: result,
    });
  } catch (error) {
    handleError(error, response, next);
  }
}
