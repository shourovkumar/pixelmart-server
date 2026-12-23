import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireBuyer } from '../../middlewares/role.middleware.js';

import {
  getMySellerApplicationController,
  submitSellerApplicationController,
} from './seller-application.controller.js';

const router = Router();

// GET /api/seller-applications/me
// Any authenticated user can view their own application status.
router.get('/me', requireAuth, getMySellerApplicationController);

// POST /api/seller-applications
// Only authenticated Buyers can submit applications.
router.post('/', requireAuth, requireBuyer, submitSellerApplicationController);

export default router;
