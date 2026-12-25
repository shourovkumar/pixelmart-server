import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  OrderServiceError,
  createOrder,
} from './order.service.js';

import {
  createOrderSchema,
} from './order.validation.js';

import {
  serializeBuyerOrder,
} from './order.serializer.js';

// POST /api/orders
// Create an Order from the authenticated Buyer's Cart.
export async function createOrderController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = createOrderSchema.safeParse(
    request.body,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Order creation data.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await createOrder(
      authenticatedUser.id as string,
      parsed.data,
    );

    response.status(result.created ? 201 : 200).json({
      success: true,

      message: result.created
        ? 'Your Order was created successfully. Payment is pending.'
        : 'An existing pending Order was returned.',

      data: {
        created: result.created,
        order: serializeBuyerOrder(result.order),
      },
    });
  } catch (error) {
    if (error instanceof OrderServiceError) {
      response.status(error.statusCode).json({
        success: false,
        message: error.message,
      });

      return;
    }

    next(error);
  }
}
