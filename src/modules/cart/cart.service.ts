import {
  ObjectId,
  type UpdateFilter,
} from 'mongodb';

import { database } from '../../database/mongodb.js';

import type {
  CartEntryDocument,
  StoredCartProduct,
  UserCartDocument,
} from './cart.types.js';

export class CartServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'CartServiceError';
  }
}

const users = database.collection<UserCartDocument>('user');

const products =
  database.collection<StoredCartProduct>('products');

function isValidObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

// Better Auth user IDs are stored as MongoDB ObjectIds.
function getUserObjectId(userId: string): ObjectId {
  if (!isValidObjectId(userId)) {
    throw new CartServiceError(
      401,
      'Invalid authenticated user identifier.',
    );
  }

  return new ObjectId(userId);
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new CartServiceError(
      500,
      'A product contains an invalid price.',
    );
  }

  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getValidCartEntries(
  storedCart: CartEntryDocument[] | undefined,
): CartEntryDocument[] {
  if (!Array.isArray(storedCart)) {
    return [];
  }

  const uniqueEntries = new Map<string, CartEntryDocument>();

  for (const entry of storedCart) {
    if (
      !entry ||
      typeof entry.productId !== 'string' ||
      !isValidObjectId(entry.productId)
    ) {
      continue;
    }

    const productId = entry.productId.toLowerCase();

    if (!uniqueEntries.has(productId)) {
      uniqueEntries.set(productId, {
        productId,
        addedAt:
          entry.addedAt instanceof Date
            ? entry.addedAt
            : new Date(0),
      });
    }
  }

  return Array.from(uniqueEntries.values());
}

// Retrieve the latest approved products and calculate prices on the server.
export async function getCart(userId: string) {
  const userObjectId = getUserObjectId(userId);

  const user = await users.findOne(
    { _id: userObjectId },
    { projection: { cart: 1 } },
  );

  if (!user) {
    throw new CartServiceError(
      404,
      'User account was not found.',
    );
  }

  const cartEntries = getValidCartEntries(user.cart);

  const productObjectIds = cartEntries.map(
    (entry) => new ObjectId(entry.productId),
  );

  let availableProducts: StoredCartProduct[] = [];

  if (productObjectIds.length > 0) {
    availableProducts = await products
      .find({
        _id: { $in: productObjectIds },
        status: 'approved',
      })
      .toArray();
  }

  const productMap = new Map(
    availableProducts.map((product) => [
      product._id.toString(),
      product,
    ]),
  );

  const items = [];
  const unavailableItems = [];

  let subtotal = 0;
  let totalSavings = 0;

  for (const entry of cartEntries) {
    const product = productMap.get(entry.productId);

    // Products that are no longer approved cannot be purchased.
    if (!product) {
      unavailableItems.push({
        productId: entry.productId,
        addedAt: entry.addedAt,
        message: 'This product is no longer available.',
      });

      continue;
    }

    const regularPrice = roundMoney(product.regularPrice);

    const unitPrice = roundMoney(
      product.discountPrice ?? product.regularPrice,
    );

    const savings = roundMoney(
      Math.max(0, regularPrice - unitPrice),
    );

    subtotal += unitPrice;
    totalSavings += savings;

    items.push({
      productId: product._id.toString(),
      name: product.name,
      category: product.category,
      shortDescription: product.shortDescription,
      thumbnailUrl: product.thumbnailUrl,
      fileType: product.fileType,

      regularPrice,

      discountPrice: product.discountPrice ?? null,

      unitPrice,

      savings,

      seller: {
        name: product.sellerName,
      },

      addedAt: entry.addedAt,
    });
  }

  return {
    items,

    unavailableItems,

    summary: {
      totalItems: cartEntries.length,
      availableItems: items.length,
      unavailableItems: unavailableItems.length,
      subtotal: roundMoney(subtotal),
      totalSavings: roundMoney(totalSavings),
    },
  };
}

// Add one approved Product to the authenticated Buyer's cart.
export async function addCartItem(
  userId: string,
  productId: string,
) {
  const userObjectId = getUserObjectId(userId);

  const normalizedProductId = productId.toLowerCase();

  if (!isValidObjectId(normalizedProductId)) {
    throw new CartServiceError(
      400,
      'Invalid product identifier.',
    );
  }

  // Verify that this Product currently exists and is approved.
  const product = await products.findOne({
    _id: new ObjectId(normalizedProductId),
    status: 'approved',
  });

  if (!product) {
    throw new CartServiceError(
      404,
      'Approved product was not found.',
    );
  }

  // The update is atomic: concurrent requests cannot add
  // the same Product ID twice.
  const update = {
    $push: {
      cart: {
        productId: normalizedProductId,
        addedAt: new Date(),
      },
    },
  } as unknown as UpdateFilter<UserCartDocument>;

  const result = await users.updateOne(
    {
      _id: userObjectId,
      'cart.productId': {
        $ne: normalizedProductId,
      },
    },
    update,
  );

  if (result.matchedCount === 0) {
    const user = await users.findOne(
      { _id: userObjectId },
      { projection: { cart: 1 } },
    );

    if (!user) {
      throw new CartServiceError(
        404,
        'User account was not found.',
      );
    }

    const alreadyExists = getValidCartEntries(
      user.cart,
    ).some(
      (entry) => entry.productId === normalizedProductId,
    );

    if (!alreadyExists) {
      throw new CartServiceError(
        409,
        'Unable to add this product to your cart.',
      );
    }

    return {
      added: false,
      cart: await getCart(userId),
    };
  }

  return {
    added: true,
    cart: await getCart(userId),
  };
}

// Remove a Product from the authenticated Buyer's cart.
export async function removeCartItem(
  userId: string,
  productId: string,
) {
  const userObjectId = getUserObjectId(userId);

  const normalizedProductId = productId.toLowerCase();

  if (!isValidObjectId(normalizedProductId)) {
    throw new CartServiceError(
      400,
      'Invalid product identifier.',
    );
  }

  const update = {
    $pull: {
      cart: {
        productId: normalizedProductId,
      },
    },
  } as unknown as UpdateFilter<UserCartDocument>;

  const result = await users.updateOne(
    {
      _id: userObjectId,
    },
    update,
  );

  if (result.matchedCount === 0) {
    throw new CartServiceError(
      404,
      'User account was not found.',
    );
  }

  return getCart(userId);
}
