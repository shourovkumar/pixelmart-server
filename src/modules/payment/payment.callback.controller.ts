import type {
  Request,
  Response,
} from 'express';

import { env } from '../../config/env.js';

export type PaymentCallbackResult =
  | 'success'
  | 'failed'
  | 'cancelled';

const paymentResultRoutes: Record<PaymentCallbackResult, string> = {
  success: '/payment/success',
  failed: '/payment/failed',
  cancelled: '/payment/cancelled',
};

// Browser callbacks only identify which gateway response page to display.
// They never prove payment or update the Order's verified payment status.
export function handlePaymentCallbackController(
  _request: Request,
  response: Response,
  result: PaymentCallbackResult,
): void {
  const destination = new URL(
    paymentResultRoutes[result],
    env.CLIENT_URL,
  );

  response.redirect(
    303,
    destination.toString(),
  );
}
