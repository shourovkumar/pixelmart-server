import type { NextFunction, Request, Response } from 'express';

import { z } from 'zod';

import { PaymentGatewayError } from './payment.gateway.service.js';

import {
  PaymentCallbackRecoveryAdminServiceError,
  recoverMissingGatewayCallback,
} from './payment.callback-recovery.admin.service.js';

import { paymentReviewParamsSchema } from './payment.admin.validation.js';

const recoveryBodySchema = z
  .object({
    confirmation: z.literal(true),
    validationId: z.string().trim().min(1).max(200),
    note: z.string().trim().min(20).max(1000),
  })
  .strict();

function getAdminId(response: Response): string {
  const admin = response.locals.authUser;

  return typeof admin?.id === 'string' ? admin.id : '';
}

// POST /api/admin/payments/reviews/:attemptId/recover-callback
export async function recoverMissingGatewayCallbackController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);

  const body = recoveryBodySchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Gateway Callback Recovery request.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });

    return;
  }

  try {
    const result = await recoverMissingGatewayCallback({
      attemptId: params.data.attemptId,
      adminId: getAdminId(response),
      validationId: body.data.validationId,
      note: body.data.note,
    });

    response.setHeader('Cache-Control', 'no-store');

    response.status(200).json({
      success: true,
      message:
        'SSLCOMMERZ confirmed the transaction. The Order has moved to administrative review and has not been marked as paid.',
      data: result,
    });
  } catch (error) {
    if (
      error instanceof PaymentCallbackRecoveryAdminServiceError ||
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
