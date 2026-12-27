import type { NextFunction, Request, Response } from 'express';

import { getAdminDashboardOverview } from './dashboard.admin.service.js';

// GET /api/admin/dashboard/overview
export async function getAdminDashboardOverviewController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await getAdminDashboardOverview();

    response.status(200).json({
      success: true,
      message: 'Admin dashboard overview retrieved successfully.',
      data,
    });
  } catch (error) {
    next(error);
  }
}
