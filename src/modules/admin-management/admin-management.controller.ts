import type { NextFunction, Request, Response } from 'express';

import { z } from 'zod';

import {
  AdminManagementServiceError,
  listAdminOrders,
  listAdminUsers,
  updateAdminUserAccountStatus,
  updateAdminUserRole,
} from './admin-management.service.js';

const userQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).optional(),
  role: z.enum(['buyer', 'seller', 'admin']).optional(),
  accountStatus: z.enum(['active', 'blocked']).optional(),
});

const orderQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).optional(),
  orderStatus: z.enum([
    'pending_payment',
    'completed',
    'cancelled',
    'expired',
    'refunded',
  ]).optional(),
  paymentStatus: z.enum([
    'pending',
    'paid',
    'failed',
    'cancelled',
    'expired',
    'review_required',
    'refunded',
  ]).optional(),
});

const userParamsSchema = z.object({
  userId: z.string().regex(/^[a-f\d]{24}$/i),
});

const updateStatusSchema = z.object({
  accountStatus: z.enum(['active', 'blocked']),
});

const updateRoleSchema = z.object({
  role: z.enum(['buyer', 'seller', 'admin']),
});

function getAdminId(response: Response): string | null {
  const authUser = response.locals.authUser as
    | { id?: unknown }
    | undefined;

  return typeof authUser?.id === 'string' ? authUser.id : null;
}

function handleManagementError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof AdminManagementServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

// GET /api/admin/management/users
export async function listAdminUsersController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = userQuerySchema.safeParse(request.query);

    if (!query.success) {
      response.status(400).json({
        success: false,
        message: 'Invalid user filters.',
        errors: query.error.flatten(),
      });
      return;
    }

    const adminId = getAdminId(response);

    if (!adminId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });
      return;
    }

    const data = await listAdminUsers(query.data);

    response.status(200).json({
      success: true,
      message: 'User accounts retrieved successfully.',
      data: {
        ...data,
        currentAdminId: adminId,
      },
    });
  } catch (error) {
    handleManagementError(error, response, next);
  }
}

// PATCH /api/admin/management/users/:userId/status
export async function updateAdminUserStatusController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const adminId = getAdminId(response);

    if (!adminId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });
      return;
    }

    const params = userParamsSchema.safeParse(request.params);
    const body = updateStatusSchema.safeParse(request.body);

    if (!params.success || !body.success) {
      response.status(400).json({
        success: false,
        message: 'Invalid account status update.',
        errors: {
          params: params.success ? undefined : params.error.flatten(),
          body: body.success ? undefined : body.error.flatten(),
        },
      });
      return;
    }

    const data = await updateAdminUserAccountStatus(
      params.data.userId,
      adminId,
      body.data.accountStatus,
    );

    response.status(200).json({
      success: true,
      message: data.changed
        ? 'User account status updated successfully.'
        : 'User account already has this status.',
      data,
    });
  } catch (error) {
    handleManagementError(error, response, next);
  }
}

// PATCH /api/admin/management/users/:userId/role
export async function updateAdminUserRoleController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const adminId = getAdminId(response);

    if (!adminId) {
      response.status(401).json({
        success: false,
        message: 'Authentication is required.',
      });
      return;
    }

    const params = userParamsSchema.safeParse(request.params);
    const body = updateRoleSchema.safeParse(request.body);

    if (!params.success || !body.success) {
      response.status(400).json({
        success: false,
        message: 'Invalid user role update.',
        errors: {
          params: params.success ? undefined : params.error.flatten(),
          body: body.success ? undefined : body.error.flatten(),
        },
      });
      return;
    }

    const data = await updateAdminUserRole(
      params.data.userId,
      adminId,
      body.data.role,
    );

    response.status(200).json({
      success: true,
      message: data.changed
        ? 'User role updated successfully.'
        : 'User already has this role.',
      data,
    });
  } catch (error) {
    handleManagementError(error, response, next);
  }
}

// GET /api/admin/management/orders
export async function listAdminOrdersController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = orderQuerySchema.safeParse(request.query);

    if (!query.success) {
      response.status(400).json({
        success: false,
        message: 'Invalid order filters.',
        errors: query.error.flatten(),
      });
      return;
    }

    const data = await listAdminOrders(query.data);

    response.status(200).json({
      success: true,
      message: 'Marketplace orders retrieved successfully.',
      data,
    });
  } catch (error) {
    handleManagementError(error, response, next);
  }
}
