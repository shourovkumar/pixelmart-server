import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireBuyer } from '../../middlewares/role.middleware.js';

import {
  handlePaymentCallbackController,
} from './payment.callback.controller.js';

import {
  requirePublicPaymentCallbackUrl,
} from './payment.callback-config.middleware.js';

import {
  createPaymentSessionController,
} from './payment.controller.js';

import {
  processPaymentIpnController,
} from './payment.ipn.controller.js';

const router = Router();

// Public IPN endpoint.
// SSLCOMMERZ calls this directly from its server.
router.post(
  '/ipn',
  processPaymentIpnController,
);

// Public browser callbacks.
// They redirect to informational pages only.
// The IPN and server-side gateway validation remain responsible
// for confirming payment status.
router.all(
  '/callback/success',
  (request, response) => {
    handlePaymentCallbackController(
      request,
      response,
      'success',
    );
  },
);

router.all(
  '/callback/fail',
  (request, response) => {
    handlePaymentCallbackController(
      request,
      response,
      'failed',
    );
  },
);

router.all(
  '/callback/cancel',
  (request, response) => {
    handlePaymentCallbackController(
      request,
      response,
      'cancelled',
    );
  },
);

// Authentication applies only to Buyer Payment APIs.
router.use(requireAuth, requireBuyer);

// Payment Sessions require a public HTTPS callback URL.
router.post(
  '/session',
  requirePublicPaymentCallbackUrl,
  createPaymentSessionController,
);

export default router;
