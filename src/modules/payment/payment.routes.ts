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
// None of these callbacks can confirm a successful payment.
router.all(
  '/callback/success',
  handlePaymentCallbackController,
);

router.all(
  '/callback/fail',
  handlePaymentCallbackController,
);

router.all(
  '/callback/cancel',
  handlePaymentCallbackController,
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
