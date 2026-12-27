import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  productRecommendationSchema,
} from './recommendation.validation.js';

import {
  getProductRecommendations,
} from './recommendation.service.js';

export async function productRecommendationController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = productRecommendationSchema.safeParse(
    request.body,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,

      message: 'Invalid product recommendation request.',

      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const result = await getProductRecommendations(
      parsed.data.query,
    );

    response.status(200).json({
      success: true,

      message: 'Product recommendations generated successfully.',

      data: result,
    });
  } catch (error) {
    next(error);
  }
}
