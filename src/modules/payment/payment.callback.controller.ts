import type {
  Request,
  Response,
} from 'express';

import { env } from '../../config/env.js';

// Gateway callbacks are browser redirects, not proof of payment.
// The Order History will show the actual server-verified status.
export function handlePaymentCallbackController(
  _request: Request,
  response: Response,
): void {
  const destination = new URL(
    '/dashboard/buyer/orders',
    env.CLIENT_URL,
  );

  destination.searchParams.set(
    'payment',
    'check-status',
  );

  response.redirect(
    303,
    destination.toString(),
  );
}
