import { Router } from 'express';

import {
  getPublicCreatorController,
  listHomepageReviewsController,
  listPublicCreatorsController,
} from './showcase.controller.js';

const router = Router();

// Public approved creators with approved product statistics.
router.get('/creators', listPublicCreatorsController);
router.get('/creators/:creatorId', getPublicCreatorController);

// Public published reviews from verified purchases.
router.get('/reviews', listHomepageReviewsController);

export default router;
