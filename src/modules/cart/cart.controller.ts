import type {
  NextFunction,
  Request,
  Response,
} from 'express';

import {
  addCartItem,
  CartServiceError,
  getCart,
  removeCartItem,
} from './cart.service.js';

import {
  addCartItemSchema,
  cartItemParamsSchema,
} from './cart.validation.js';

function handleCartError(
  error: unknown,
  response: Response,
  next: NextFunction,
): void {
  if (error instanceof CartServiceError) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
    });

    return;
  }

  next(error);
}

// GET /api/cart
export async function getCartController(
  _request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = response.locals.authUser.id as string;

    const cart = await getCart(userId);

    response.status(200).json({
      success: true,
      message: 'Your shopping cart was retrieved successfully.',
      data: {
        cart,
      },
    });
  } catch (error) {
    handleCartError(error, response, next);
  }
}

// POST /api/cart/items
export async function addCartItemController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = addCartItemSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid cart item data.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const userId = response.locals.authUser.id as string;

    const result = await addCartItem(
      userId,
      parsed.data.productId,
    );

    response.status(result.added ? 201 : 200).json({
      success: true,

      message: result.added
        ? 'Product added to your cart successfully.'
        : 'This product is already in your cart.',

      data: {
        added: result.added,
        cart: result.cart,
      },
    });
  } catch (error) {
    handleCartError(error, response, next);
  }
}

// DELETE /api/cart/items/:productId
export async function removeCartItemController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const parsed = cartItemParamsSchema.safeParse(
    request.params,
  );

  if (!parsed.success) {
    response.status(400).json({
      success: false,
      message: 'Invalid product identifier.',
      errors: parsed.error.flatten(),
    });

    return;
  }

  try {
    const userId = response.locals.authUser.id as string;

    const cart = await removeCartItem(
      userId,
      parsed.data.productId,
    );

    response.status(200).json({
      success: true,
      message: 'Product removed from your cart successfully.',
      data: {
        cart,
      },
    });
  } catch (error) {
    handleCartError(error, response, next);
  }
}
