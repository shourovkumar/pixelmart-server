import { Router } from 'express';

import { recoverMissingGatewayCallbackController } from './payment.callback-recovery.admin.controller.js';

import { requireAuth } from '../../middlewares/auth.middleware.js';

import { requireAdmin } from '../../middlewares/role.middleware.js';

import {
  fulfillPaymentReviewController,
  getPaymentReviewDetailsController,
  listPaymentReviewsController,
  recordManualPaymentVerificationController,
  revalidatePaymentReviewController,
} from './payment.admin.controller.js';

import { queryExpiredPaymentAttemptGatewayController } from './payment.transaction-query.admin.controller.js';

import {
  holdExpiredPendingPaymentController,
  releaseFailedPendingPaymentHoldController,
} from './payment.pending-hold.admin.controller.js';

import {
  checkPaymentRefundStatusController,
  initiatePaymentRefundController,
  listPaymentRefundsController,
} from './payment.refund.admin.controller.js';

const router = Router();

// Every Admin Payment Review endpoint requires:
// 1. An authenticated session.
// 2. The Admin role.
router.use(requireAuth, requireAdmin);

// Retrieve Payment Review queue.
router.get('/reviews', listPaymentReviewsController);

// Read-only SSLCOMMERZ Gateway Status Query for Expired Attempts.
router.get('/reviews/:attemptId/gateway-status', queryExpiredPaymentAttemptGatewayController);

// Place an expired Order on Hold after a fresh matching PENDING Gateway query.
router.post('/reviews/:attemptId/gateway-hold', holdExpiredPendingPaymentController);

// Release the Hold only after a fresh matching FAILED Gateway query.
router.post(
  '/reviews/:attemptId/gateway-hold/release',
  releaseFailedPendingPaymentHoldController,
);

// Retrieve Refund History for a Payment Attempt.
router.get('/reviews/:attemptId/refunds', listPaymentRefundsController);

// Initiate an Admin-approved Partial or Full Refund.
router.post('/reviews/:attemptId/refunds', initiatePaymentRefundController);

// Query authoritative SSLCOMMERZ Refund Status.
router.post(
  '/reviews/:attemptId/refunds/:refundId/status',
  checkPaymentRefundStatusController,
);

// Recover a missing browser Callback/IPN after authoritative SSLCOMMERZ Validation.
router.post('/reviews/:attemptId/recover-callback', recoverMissingGatewayCallbackController);

// Retrieve a Payment Attempt and its Audit History.
router.get('/reviews/:attemptId', getPaymentReviewDetailsController);

// Revalidate the transaction directly with SSLCOMMERZ.
router.post('/reviews/:attemptId/revalidate', revalidatePaymentReviewController);

// Record an Admin's independent manual verification.
router.post('/reviews/:attemptId/manual-verification', recordManualPaymentVerificationController);

// Fulfill an Order only after server-side Gateway verification.
router.post('/reviews/:attemptId/fulfill', fulfillPaymentReviewController);

export default router;
