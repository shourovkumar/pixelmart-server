import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  getBuyerOrderById,
  listBuyerOrders,
  OrderQueryServiceError,
} from './order.query.service.js';

import {
  listMyOrdersSchema,
  orderIdParamsSchema,
} from './order.validation.js';

import {
  serializeBuyerOrder,
} from './order.serializer.js';

function handleQueryError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof OrderQueryServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

// GET /api/orders
// Retrieve the authenticated Buyer's Order History.
export async function listBuyerOrdersController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = listMyOrdersSchema.safeParse(
    request.query,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Order History query parameters.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const result = await listBuyerOrders(
      authenticatedUser.id as string,
      parsed.data,
    );

    response.status(200).json({
      success: true,

      message: 'Your Orders were retrieved successfully.',

      data: {
        orders: result.orders.map(serializeBuyerOrder),

        pagination: result.pagination,
      },
    });
  } catch (error) {
    handleQueryError(error, response, next);
  }
}

// GET /api/orders/:orderId
// Retrieve one Order belonging to the authenticated Buyer.
export async function getBuyerOrderController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = orderIdParamsSchema.safeParse(
    request.params,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid Order identifier.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const authenticatedUser = response.locals.authUser;

    const order = await getBuyerOrderById(
      authenticatedUser.id as string,
      parsed.data.orderId,
    );

    response.status(200).json({
      success: true,

      message: 'Order details were retrieved successfully.',

      data: {
        order: serializeBuyerOrder(order),
      },
    });
  } catch (error) {
    handleQueryError(error, response, next);
  }
}
