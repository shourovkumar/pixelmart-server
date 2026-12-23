import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAdmin } from '../../middlewares/role.middleware.js';

import {
  approveSellerApplicationController,
  listSellerApplicationsController,
  rejectSellerApplicationController,
} from './seller-application.admin.controller.js';

const router = Router();

// All Admin Seller Application routes require authentication and Admin role.
router.use(requireAuth, requireAdmin);

// GET /api/admin/seller-applications
router.get('/', listSellerApplicationsController);

// PATCH /api/admin/seller-applications/:userId/approve
router.patch('/:userId/approve', approveSellerApplicationController);

// PATCH /api/admin/seller-applications/:userId/reject
router.patch('/:userId/reject', rejectSellerApplicationController);

export default router;
