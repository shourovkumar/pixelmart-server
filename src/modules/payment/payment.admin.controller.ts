import type { NextFunction, Request, Response } from 'express';

import { PaymentGatewayError } from './payment.gateway.service.js';

import {
  PaymentAdminServiceError,
  fulfillPaymentReview,
  getPaymentReviewDetails,
  listPaymentReviews,
  recordManualPaymentVerification,
  revalidatePaymentReview,
} from './payment.admin.service.js';

import {
  fulfillPaymentReviewSchema,
  listPaymentReviewsSchema,
  paymentReviewParamsSchema,
  recordManualVerificationSchema,
} from './payment.admin.validation.js';

function handleAdminPaymentError(error: unknown, response: Response, next: NextFunction): void {
  if (error instanceof PaymentAdminServiceError || error instanceof PaymentGatewayError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

function getAuthenticatedAdminId(response: Response): string {
  const authenticatedUser = response.locals.authUser;

  return typeof authenticatedUser?.id === 'string' ? authenticatedUser.id : '';
}

// GET /api/admin/payments/reviews
export async function listPaymentReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listPaymentReviewsSchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Review query parameters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await listPaymentReviews(parsed.data);

    response.status(200).json({
      success: true,
      message: 'Payment Review queue retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleAdminPaymentError(error, response, next);
  }
}

// GET /api/admin/payments/reviews/:attemptId
export async function getPaymentReviewDetailsController(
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
    const result = await getPaymentReviewDetails(parsed.data.attemptId);

    response.status(200).json({
      success: true,
      message: 'Payment Review details retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleAdminPaymentError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/revalidate
export async function revalidatePaymentReviewController(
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
    const adminId = getAuthenticatedAdminId(response);

    const result = await revalidatePaymentReview(parsed.data.attemptId, adminId);

    response.status(200).json({
      success: true,

      message: result.matches
        ? 'Gateway transaction revalidated successfully.'
        : 'Gateway transaction has mismatches and remains under review.',

      data: result,
    });
  } catch (error) {
    handleAdminPaymentError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/manual-verification
export async function recordManualPaymentVerificationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Attempt identifier.',
      errors: params.error.flatten(),
    });

    return;
  }

  const body = recordManualVerificationSchema.safeParse(request.body);

  if (!body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Manual Verification data.',
      errors: body.error.flatten(),
    });

    return;
  }

  try {
    const adminId = getAuthenticatedAdminId(response);

    const result = await recordManualPaymentVerification(params.data.attemptId, adminId, body.data);

    response.status(201).json({
      success: true,
      message: 'Manual Verification recorded successfully.',
      data: {
        audit: result,
      },
    });
  } catch (error) {
    handleAdminPaymentError(error, response, next);
  }
}

// POST /api/admin/payments/reviews/:attemptId/fulfill
export async function fulfillPaymentReviewController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = paymentReviewParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Attempt identifier.',
      errors: params.error.flatten(),
    });

    return;
  }

  const body = fulfillPaymentReviewSchema.safeParse(request.body);

  if (!body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Payment Fulfillment data.',
      errors: body.error.flatten(),
    });

    return;
  }

  try {
    const adminId = getAuthenticatedAdminId(response);

    const result = await fulfillPaymentReview(params.data.attemptId, adminId, body.data);

    response.status(200).json({
      success: true,

      message:
        result.status === 'already_paid'
          ? 'The Order was already paid using this transaction.'
          : 'Payment verified and Order Fulfilled successfully.',

      data: {
        payment: result,
      },
    });
  } catch (error) {
    handleAdminPaymentError(error, response, next);
  }
}
