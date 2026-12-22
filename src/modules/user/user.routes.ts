import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.middleware.js';

const router = Router();

// GET /api/users/me
// Returns the currently authenticated user's profile.
router.get('/me', requireAuth, (_request, response) => {
  const user = response.locals.authUser;

  return response.status(200).json({
    success: true,
    message: 'User profile retrieved successfully.',

    data: {
      user,
    },
  });
});

export default router;
