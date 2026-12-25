import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';

import { requireAdmin } from '../../middlewares/role.middleware.js';

import {
  fulfillPaymentReviewController,
  getPaymentReviewDetailsController,
  listPaymentReviewsController,
  recordManualPaymentVerificationController,
  revalidatePaymentReviewController,
} from './payment.admin.controller.js';

const router = Router();

// Every Admin Payment Review endpoint requires:
// 1. An authenticated session.
// 2. The Admin role.
router.use(requireAuth, requireAdmin);

// Retrieve Payment Review queue.
router.get('/reviews', listPaymentReviewsController);

// Retrieve a Payment Attempt and its Audit History.
router.get('/reviews/:attemptId', getPaymentReviewDetailsController);

// Revalidate the transaction directly with SSLCOMMERZ.
router.post('/reviews/:attemptId/revalidate', revalidatePaymentReviewController);

// Record an Admin's independent manual verification.
router.post('/reviews/:attemptId/manual-verification', recordManualPaymentVerificationController);

// Fulfill an Order only after server-side Gateway verification.
router.post('/reviews/:attemptId/fulfill', fulfillPaymentReviewController);

export default router;
