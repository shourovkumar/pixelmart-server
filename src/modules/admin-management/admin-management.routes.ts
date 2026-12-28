import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAdmin } from '../../middlewares/role.middleware.js';

import {
  listAdminOrdersController,
  listAdminUsersController,
  updateAdminUserStatusController,
  updateAdminUserRoleController,
} from './admin-management.controller.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/users', listAdminUsersController);
router.patch('/users/:userId/status', updateAdminUserStatusController);
router.patch('/users/:userId/role', updateAdminUserRoleController);
router.get('/orders', listAdminOrdersController);

export default router;
