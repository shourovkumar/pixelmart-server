import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  PaymentIpnError,
  processPaymentIpn,
} from './payment.ipn.service.js';

// POST /api/payments/ipn
// Public endpoint called directly by SSLCOMMERZ.
export async function processPaymentIpnController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await processPaymentIpn(request.body);

    // Acknowledge only after processing has completed.
    response
      .status(200)
      .type('text/plain')
      .send('OK');
  } catch (error) {
    if (error instanceof PaymentIpnError) {
      response
        .status(error.statusCode)
        .type('text/plain')
        .send('IPN rejected');

      return;
    }

    next(error);
  }
}
