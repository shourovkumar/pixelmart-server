import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAdmin } from '../../middlewares/role.middleware.js';

import {
  approveAdminProductController,
  archiveAdminProductController,
  getAdminProductController,
  listAdminProductsController,
  rejectAdminProductController,
} from './product.admin.controller.js';

import { deleteAdminProductController } from './product.admin.delete.controller.js';

const router = Router();

// All Admin Product routes require authentication and Admin role.
router.use(requireAuth, requireAdmin);

// GET /api/admin/products
router.get('/', listAdminProductsController);

// GET /api/admin/products/:productId
router.get('/:productId', getAdminProductController);

// PATCH /api/admin/products/:productId/approve
router.patch('/:productId/approve', approveAdminProductController);

// PATCH /api/admin/products/:productId/reject
router.patch('/:productId/reject', rejectAdminProductController);

// PATCH /api/admin/products/:productId/archive
router.patch('/:productId/archive', archiveAdminProductController);

// DELETE /api/admin/products/:productId
router.delete('/:productId', deleteAdminProductController);

export default router;
