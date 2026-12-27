import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireAdmin } from '../../middlewares/role.middleware.js';

import { getAdminDashboardOverviewController } from './dashboard.admin.controller.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/overview', getAdminDashboardOverviewController);

export default router;
