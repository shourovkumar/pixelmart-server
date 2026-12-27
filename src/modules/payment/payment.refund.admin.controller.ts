import type { NextFunction, Request, Response } from 'express';

import { z } from 'zod';

import { PaymentGatewayError } from './payment.gateway.service.js';

import {
  PaymentRefundGatewayError,
} from './payment.refund.gateway.service.js';

import {
  PaymentRefundAdminServiceError,
  checkPaymentRefundStatus,
  initiatePaymentRefund,
  listPaymentRefunds,
} from './payment.refund.admin.service.js';

import { paymentReviewParamsSchema } from './payment.admin.validation.js';

const refundParamsSchema = z
  .object({
    attemptId: z.string().regex(/^[a-f\d]{24}$/i),
    refundId: z.string().regex(/^[a-f\d]{24}$/i),
  })
  .strict();

const initiateRefundSchema = z
  .object({
    confirmation: z.literal(true),
    idempotencyKey: z.string().uuid(),
    amount: z
      .number()
      .positive()
      .refine(
        value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
        'Refund amount can have at most two decimal places.',
      ),
    reason: z.string().trim().min(20).max(255),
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
    error instanceof PaymentRefundAdminServiceError ||
    error instanceof PaymentRefundGatewayError ||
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

// GET /api/admin/payments/reviews/:attemptId/refunds
export async function listPaymentRefundsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Attempt identifier.',
    });
    return;
  }

  try {
    const result = await listPaymentRefunds(params.data.attemptId);

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      message: 'Payment Refund History retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/refunds
export async function initiatePaymentRefundController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);
  const body = initiateRefundSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Refund request.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const result = await initiatePaymentRefund(
      params.data.attemptId,
      getAdminId(response),
      body.data.idempotencyKey,
      body.data.amount,
      body.data.reason,
    );

    response.setHeader('Cache-Control', 'no-store');
    response.status(result.status === 'processing' ? 202 : 200).json({
      success: true,
      message:
        result.status === 'processing'
          ? 'Refund request was initiated. The final Refund Status must be checked separately.'
          : result.status === 'failed'
            ? 'SSLCOMMERZ rejected the Refund request.'
            : 'Refund outcome requires manual reconciliation. The amount remains reserved.',
      data: result,
    });
  } catch (error) {
    handleError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/refunds/:refundId/status
export async function checkPaymentRefundStatusController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = refundParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Refund identifier.',
    });
    return;
  }

  try {
    const result = await checkPaymentRefundStatus(
      params.data.attemptId,
      params.data.refundId,
      getAdminId(response),
    );

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({
      success: true,
      message: result.fullyRefunded
        ? 'SSLCOMMERZ confirmed the full Refund. The Order is now Refunded.'
        : 'Gateway Refund Status checked successfully.',
      data: result,
    });
  } catch (error) {
    handleError(error, response, next);
  }
}
