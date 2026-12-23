import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';
import { requireSeller } from '../../middlewares/role.middleware.js';

import { createProductUploadIntentController } from './product.controller.js';

const router = Router();

// POST /api/products/upload-intent
// Only authenticated Sellers can request an upload permission.
router.post('/upload-intent', requireAuth, requireSeller, createProductUploadIntentController);

export default router;
