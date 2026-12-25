import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireBuyer } from '../../middlewares/role.middleware.js';

import {
  createOrderController,
} from './order.controller.js';

import {
  getBuyerOrderController,
  listBuyerOrdersController,
} from './order.query.controller.js';

const router = Router();

// Every Order endpoint requires an authenticated Buyer.
router.use(requireAuth, requireBuyer);

// GET /api/orders
// Retrieve the Buyer's Order History.
router.get('/', listBuyerOrdersController);

// GET /api/orders/:orderId
// Retrieve one Order's details.
router.get('/:orderId', getBuyerOrderController);

// POST /api/orders
// Creates one Order from the Buyer's current Cart.
router.post('/', createOrderController);

export default router;
