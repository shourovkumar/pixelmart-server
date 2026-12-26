import type { NextFunction, Request, Response } from 'express';

import { PaymentGatewayError } from './payment.gateway.service.js';

import {
  PaymentTransactionQueryAdminServiceError,
  queryExpiredPaymentAttemptGateway,
} from './payment.transaction-query.admin.service.js';

import { paymentReviewParamsSchema } from './payment.admin.validation.js';

// GET /api/admin/payments/reviews/:attemptId/gateway-status
export async function queryExpiredPaymentAttemptGatewayController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = paymentReviewParamsSchema.safeParse(request.params);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Attempt identifier.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await queryExpiredPaymentAttemptGateway(parsed.data.attemptId);

    response.setHeader('Cache-Control', 'no-store');

    response.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (
      error instanceof PaymentTransactionQueryAdminServiceError ||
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
}
