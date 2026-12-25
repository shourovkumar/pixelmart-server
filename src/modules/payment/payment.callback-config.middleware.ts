import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import { isIP } from 'node:net';

import { env } from '../../config/env.js';

// Payment Sessions must use an Internet-reachable HTTPS callback URL.
// Localhost and IP-literal URLs are rejected.
export function requirePublicPaymentCallbackUrl(
  _request: Request,
  response: Response,
  next: NextFunction,
): void {
  const callbackBaseUrl =
    env.SSLCOMMERZ_CALLBACK_BASE_URL;

  if (!callbackBaseUrl) {
    response.status(503).json({
      success: false,
      message:
        'Payment is not ready. A public HTTPS callback URL must be configured first.',
    });

    return;
  }

  try {
    const parsedUrl = new URL(callbackBaseUrl);

    const hostname = parsedUrl.hostname.toLowerCase();

    const isLocalHostname =
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local');

    const isIpAddress = isIP(hostname) !== 0;

    if (
      parsedUrl.protocol !== 'https:' ||
      !hostname.includes('.') ||
      isLocalHostname ||
      isIpAddress ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.search ||
      parsedUrl.hash
    ) {
      response.status(503).json({
        success: false,
        message:
          'Payment requires a valid public HTTPS callback URL.',
      });

      return;
    }

    next();
  } catch {
    response.status(503).json({
      success: false,
      message:
        'The configured Payment callback URL is invalid.',
    });
  }
}
