import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireSeller } from '../../middlewares/role.middleware.js';

import {
  createProductController,
  createProductUploadIntentController,
} from './product.controller.js';

import {
  getSellerProductsController,
} from './product.seller.controller.js';

const router = Router();

// GET /api/products/mine
// A Seller can only retrieve products owned by their own account.
router.get(
  '/mine',
  requireAuth,
  requireSeller,
  getSellerProductsController,
);

// POST /api/products/upload-intent
// Only authenticated Sellers can request upload permission.
router.post(
  '/upload-intent',
  requireAuth,
  requireSeller,
  createProductUploadIntentController,
);

// POST /api/products
// Only authenticated Sellers can create products.
router.post(
  '/',
  requireAuth,
  requireSeller,
  createProductController,
);

export default router;
