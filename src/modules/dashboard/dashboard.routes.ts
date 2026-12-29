import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import {
  requireBuyer,
  requireSeller,
} from '../../middlewares/role.middleware.js';

import {
  getSellerDashboardOverviewController,
  getSellerSalesHistoryController,
} from './dashboard.seller.controller.js';

import {
  getBuyerDashboardOverviewController,
} from './dashboard.buyer.controller.js';

const router = Router();

router.get(
  '/seller/overview',
  requireAuth,
  requireSeller,
  getSellerDashboardOverviewController,
);

router.get(
  '/seller/sales',
  requireAuth,
  requireSeller,
  getSellerSalesHistoryController,
);

router.get(
  '/buyer/overview',
  requireAuth,
  requireBuyer,
  getBuyerDashboardOverviewController,
);

export default router;
