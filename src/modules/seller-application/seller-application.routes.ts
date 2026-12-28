import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import {
  requireBuyer,
  requireSeller,
} from '../../middlewares/role.middleware.js';

import {
  getMySellerApplicationController,
  submitSellerApplicationController,
  updateMySellerStoreController,
} from './seller-application.controller.js';

const router = Router();

// GET /api/seller-applications/me
// Any authenticated user can view their own application status.
router.get('/me', requireAuth, getMySellerApplicationController);

// Update the authenticated Seller's public store settings.
router.patch(
  '/store',
  requireAuth,
  requireSeller,
  updateMySellerStoreController,
);

// POST /api/seller-applications
// Only authenticated Buyers can submit applications.
router.post('/', requireAuth, requireBuyer, submitSellerApplicationController);

export default router;
