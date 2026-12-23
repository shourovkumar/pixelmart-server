import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireSeller } from '../../middlewares/role.middleware.js';

import {
  createProductController,
  createProductUploadIntentController,
} from './product.controller.js';

const router = Router();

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
