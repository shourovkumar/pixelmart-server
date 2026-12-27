import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireSeller } from '../../middlewares/role.middleware.js';

import {
  getSellerDashboardOverviewController,
  getSellerSalesHistoryController,
} from './dashboard.seller.controller.js';

const router = Router();

router.use(requireAuth, requireSeller);

router.get('/seller/overview', getSellerDashboardOverviewController);

router.get('/seller/sales', getSellerSalesHistoryController);

export default router;
