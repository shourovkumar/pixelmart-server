import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireBuyer } from '../../middlewares/role.middleware.js';

import {
  addCartItemController,
  getCartController,
  removeCartItemController,
} from './cart.controller.js';

const router = Router();

// Every Cart endpoint requires an authenticated Buyer.
router.use(requireAuth, requireBuyer);

// GET /api/cart
router.get('/', getCartController);

// POST /api/cart/items
router.post('/items', addCartItemController);

// DELETE /api/cart/items/:productId
router.delete('/items/:productId', removeCartItemController);

export default router;
