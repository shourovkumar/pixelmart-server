import type { RequestHandler } from 'express';

import type { AuthSession } from './auth.middleware.js';

export type UserRole = 'admin' | 'seller' | 'buyer';

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (_request, response, next) => {
    const session = response.locals.authSession as AuthSession | undefined;

    // Authentication middleware must run first.
    if (!session?.user) {
      response.status(401).json({
        success: false,
        message: 'Authentication required.',
      });

      return;
    }

    const userRole = session.user.role as UserRole;

    // Check whether the authenticated user's role is permitted.
    if (!allowedRoles.includes(userRole)) {
      response.status(403).json({
        success: false,
        message: 'You do not have permission to access this resource.',
      });

      return;
    }

    next();
  };
}

// Reusable role guards for future modules.
export const requireAdmin = requireRole('admin');
export const requireSeller = requireRole('seller');
export const requireBuyer = requireRole('buyer');
