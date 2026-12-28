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

import {
  archiveSellerProductController,
  updateSellerProductController,
} from './product.seller.manage.controller.js';

import {
  getPublicProductController,
  listPublicProductsController,
} from './product.public.controller.js';

const router = Router();

// GET /api/products
// Public marketplace listing.
// Only approved products are returned.
router.get('/', listPublicProductsController);

// GET /api/products/mine
// A Seller can only retrieve products owned by their own account.
// Keep this route BEFORE /:productId.
router.get(
  '/mine',
  requireAuth,
  requireSeller,
  getSellerProductsController,
);

// Seller-owned product editing and archiving.
router.patch(
  '/:productId',
  requireAuth,
  requireSeller,
  updateSellerProductController,
);

router.patch(
  '/:productId/archive',
  requireAuth,
  requireSeller,
  archiveSellerProductController,
);

// GET /api/products/:productId
// Public details of one approved product.
// No authentication is required.
router.get('/:productId', getPublicProductController);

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
