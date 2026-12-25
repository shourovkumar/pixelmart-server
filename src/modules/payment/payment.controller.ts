import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  createPaymentSession,
  PaymentServiceError,
} from './payment.service.js';

import {
  createPaymentSessionSchema,
} from './payment.validation.js';

// POST /api/payments/session
// Create or reuse a secure SSLCOMMERZ Payment Session.
export async function createPaymentSessionController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = createPaymentSessionSchema.safeParse(
    request.body,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Session data.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await createPaymentSession(
      authenticatedUser.id as string,
      parsed.data,
    );

    response.status(result.reused ? 200 : 201).json({
      success: true,

      message: result.reused
        ? 'Your existing Payment Session was retrieved.'
        : 'Your Payment Session was created successfully.',

      data: {
        payment: result,
      },
    });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
