import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireBuyer } from '../../middlewares/role.middleware.js';

import {
  createOrderController,
} from './order.controller.js';

import {
  downloadBuyerOrderProductController,
} from './order.download.controller.js';

import {
  getBuyerOrderController,
  listBuyerOrdersController,
} from './order.query.controller.js';

const router = Router();

// Every Order endpoint requires:
// 1. An authenticated session.
// 2. The Buyer role.
router.use(requireAuth, requireBuyer);

// GET /api/orders
// Retrieve the Buyer's Order History.
router.get('/', listBuyerOrdersController);

// GET /api/orders/:orderId/items/:productId/download
// Generate a private, purchase-authorized download URL.
router.get(
  '/:orderId/items/:productId/download',
  downloadBuyerOrderProductController,
);

// GET /api/orders/:orderId
// Retrieve one Order belonging to the authenticated Buyer.
router.get('/:orderId', getBuyerOrderController);

// POST /api/orders
// Creates one Order from the Buyer's current Cart.
router.post('/', createOrderController);

export default router;
