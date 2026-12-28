import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import {
  requireAdmin,
  requireBuyer,
  requireSeller,
} from '../../middlewares/role.middleware.js';

import {
  createProductReviewController,
  deleteProductReviewController,
  listAdminProductReviewsController,
  listMyProductReviewsController,
  listPublicProductReviewsController,
  listSellerProductReviewsController,
  moderateProductReviewController,
  updateProductReviewController,
} from './review.controller.js';

const router = Router();

// Public product reviews: only published reviews of approved products.
router.get('/products/:productId', listPublicProductReviewsController);

// Buyer review management. Server-side purchase verification is mandatory.
router.post(
  '/products/:productId',
  requireAuth,
  requireBuyer,
  createProductReviewController,
);
router.patch(
  '/products/:productId/:reviewId',
  requireAuth,
  requireBuyer,
  updateProductReviewController,
);
router.delete(
  '/products/:productId/:reviewId',
  requireAuth,
  requireBuyer,
  deleteProductReviewController,
);
router.get('/mine', requireAuth, requireBuyer, listMyProductReviewsController);

// Sellers can read reviews only for products owned by their own account.
router.get('/seller', requireAuth, requireSeller, listSellerProductReviewsController);

// Admin review queue and moderation.
router.get('/admin', requireAuth, requireAdmin, listAdminProductReviewsController);
router.patch(
  '/admin/:productId/:reviewId',
  requireAuth,
  requireAdmin,
  moderateProductReviewController,
);

export default router;
