import type { NextFunction, Request, Response } from 'express';

import {
  getPublicCreator,
  listHomepageReviews,
  listPublicCreators,
} from './showcase.service.js';

import {
  getPublicCreatorParamsSchema,
  showcaseListQuerySchema,
} from './showcase.validation.js';

function parseQuery(request: Request, response: Response) {
  const parsed = showcaseListQuerySchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid showcase query parameters.',
      errors: parsed.error.flatten(),
    });

    return null;
  }

  return parsed.data;
}

export async function listPublicCreatorsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const query = parseQuery(request, response);

  if (!query) return;

  try {
    const data = await listPublicCreators(query);

    response.status(200).json({
      success: true,
      message: 'Featured creators retrieved successfully.',
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function listHomepageReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const query = parseQuery(request, response);

  if (!query) return;

  try {
    const data = await listHomepageReviews(query);

    response.status(200).json({
      success: true,
      message: 'Featured customer reviews retrieved successfully.',
      data,
    });
  } catch (error) {
    next(error);
  }
}

export async function getPublicCreatorController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = getPublicCreatorParamsSchema.safeParse(request.params);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid creator identifier.',
      errors: parsed.error.flatten(),
    });
    return;
  }

  try {
    const creator = await getPublicCreator(parsed.data.creatorId);

    if (!creator) {
      response.status(404).json({
        success: false,
        message: 'Creator storefront was not found.',
      });
      return;
    }

    response.status(200).json({
      success: true,
      message: 'Creator storefront retrieved successfully.',
      data: { creator },
    });
  } catch (error) {
    next(error);
  }
}
