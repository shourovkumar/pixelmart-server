import type { NextFunction, Request, Response } from 'express';

import {
  createProductReview,
  deleteProductReview,
  listAdminProductReviews,
  listMyProductReviews,
  listPublicProductReviews,
  listSellerProductReviews,
  moderateProductReview,
  ReviewServiceError,
  updateProductReview,
} from './review.service.js';

import {
  createProductReviewSchema,
  listManagedReviewsQuerySchema,
  listProductReviewsQuerySchema,
  moderateProductReviewSchema,
  reviewItemParamsSchema,
  reviewProductParamsSchema,
  updateProductReviewSchema,
} from './review.validation.js';

function handleControllerError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof ReviewServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }

  next(error);
}

export async function listPublicProductReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = reviewProductParamsSchema.safeParse(request.params);
  const query = listProductReviewsQuerySchema.safeParse(request.query);

  if (!params.success || !query.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product review request.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        query: query.success ? undefined : query.error.flatten(),
      },
    });
    return;
  }

  try {
    const result = await listPublicProductReviews(params.data.productId, query.data);
    response.status(200).json({
      success: true,
      message: 'Product reviews retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function createProductReviewController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = reviewProductParamsSchema.safeParse(request.params);
  const body = createProductReviewSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product review information.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const user = response.locals.authUser;
    const review = await createProductReview(
      user.id,
      typeof user.name === 'string' ? user.name : 'Verified Buyer',
      params.data.productId,
      body.data,
    );

    response.status(201).json({
      success: true,
      message: 'Your product review was submitted successfully.',
      data: { review },
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function updateProductReviewController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = reviewItemParamsSchema.safeParse(request.params);
  const body = updateProductReviewSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product review information.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const user = response.locals.authUser;
    const review = await updateProductReview(
      user.id,
      params.data.productId,
      params.data.reviewId,
      body.data,
    );

    response.status(200).json({
      success: true,
      message: 'Your review was updated successfully.',
      data: { review },
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function deleteProductReviewController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = reviewItemParamsSchema.safeParse(request.params);

  if (!params.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product review identifier.',
      errors: params.error.flatten(),
    });
    return;
  }

  try {
    const user = response.locals.authUser;
    await deleteProductReview(
      user.id,
      params.data.productId,
      params.data.reviewId,
    );

    response.status(200).json({
      success: true,
      message: 'Your review was deleted successfully.',
      data: { deleted: true },
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function listMyProductReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const query = listProductReviewsQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid review query parameters.',
      errors: query.error.flatten(),
    });
    return;
  }

  try {
    const user = response.locals.authUser;
    const result = await listMyProductReviews(user.id, query.data);
    response.status(200).json({
      success: true,
      message: 'Your reviews retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function listSellerProductReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const query = listManagedReviewsQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid seller review query parameters.',
      errors: query.error.flatten(),
    });
    return;
  }

  try {
    const user = response.locals.authUser;
    const result = await listSellerProductReviews(user.id, query.data);
    response.status(200).json({
      success: true,
      message: 'Your product reviews retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function listAdminProductReviewsController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const query = listManagedReviewsQuerySchema.safeParse(request.query);

  if (!query.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid admin review query parameters.',
      errors: query.error.flatten(),
    });
    return;
  }

  try {
    const result = await listAdminProductReviews(query.data);
    response.status(200).json({
      success: true,
      message: 'Product reviews retrieved successfully.',
      data: result,
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}

export async function moderateProductReviewController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const params = reviewItemParamsSchema.safeParse(request.params);
  const body = moderateProductReviewSchema.safeParse(request.body);

  if (!params.success || !body.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid review moderation information.',
      errors: {
        params: params.success ? undefined : params.error.flatten(),
        body: body.success ? undefined : body.error.flatten(),
      },
    });
    return;
  }

  try {
    const result = await moderateProductReview(
      params.data.productId,
      params.data.reviewId,
      body.data,
    );

    response.status(200).json({
      success: true,
      message: `Review ${body.data.status === 'hidden' ? 'hidden' : 'published'} successfully.`,
      data: { review: result },
    });
  } catch (error) {
    handleControllerError(error, response, next);
  }
}
