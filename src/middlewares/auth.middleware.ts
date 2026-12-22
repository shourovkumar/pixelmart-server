import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';

import { auth } from '../modules/auth/auth.js';

export type AuthSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

export async function requireAuth(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });

    // No valid session.
    if (!session?.user) {
      response.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.',
      });

      return;
    }

    // Blocked accounts cannot access protected APIs.
    if (session.user.accountStatus === 'blocked') {
      response.status(403).json({
        success: false,
        message: 'Your account has been blocked. Please contact support.',
      });

      return;
    }

    // Make the verified session available to subsequent middleware.
    response.locals.authSession = session;
    response.locals.authUser = session.user;

    next();
  } catch (error) {
    next(error);
  }
}
