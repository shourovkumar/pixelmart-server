import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import {
  productRecommendationController,
} from './recommendation.controller.js';

const router = Router();

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const MAX_REQUESTS_PER_WINDOW = 5;

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const requestsByIp = new Map<string, RateLimitEntry>();

function recommendationRateLimit(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const now = Date.now();

  const key =
    request.ip ||
    request.socket.remoteAddress ||
    'unknown';

  const existing = requestsByIp.get(key);

  if (!existing || existing.resetAt <= now) {
    requestsByIp.set(key, {
      count: 1,

      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });

    next();

    return;
  }

  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000),
    );

    response.setHeader(
      'Retry-After',
      String(retryAfterSeconds),
    );

    response.status(429).json({
      success: false,

      message:
        'Too many recommendation requests. Please try again later.',
    });

    return;
  }

  existing.count += 1;

  requestsByIp.set(key, existing);

  // Clean expired entries if the map becomes large.
  if (requestsByIp.size > 1000) {
    for (const [ip, entry] of requestsByIp.entries()) {
      if (entry.resetAt <= now) {
        requestsByIp.delete(ip);
      }
    }
  }

  next();
}

// POST /api/recommendations
router.post(
  '/',
  recommendationRateLimit,
  productRecommendationController,
);

export default router;
