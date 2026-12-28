import { ObjectId } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { ProductDocument } from './product.types.js';
import { AdminProductServiceError } from './product.admin.service.js';

/**
 * Remove a product from the public marketplace without destroying
 * its purchase history, embedded reviews or private download file.
 *
 * The conditional Product update conflicts with an in-flight Order
 * transaction that is acquiring the checkout lifecycle guard.
 */
export async function deleteAdminProduct(productId: string) {
  if (!/^[a-f\d]{24}$/i.test(productId)) {
    throw new AdminProductServiceError(
      400,
      'Invalid product identifier.',
    );
  }

  const _id = new ObjectId(productId);
  const products = database.collection<ProductDocument>('products');

  const product = await products.findOne({ _id });

  if (!product) {
    throw new AdminProductServiceError(
      404,
      'Product was not found.',
    );
  }

  if (product.status === 'archived') {
    return {
      deleted: true,
      archived: true,
      permanentlyDeleted: false,
      changed: false,
      productId: _id.toHexString(),
      message: 'This product was already removed from the public marketplace.',
    };
  }

  const result = await products.updateOne(
    {
      _id,
      status: product.status,
    },
    {
      $set: {
        status: 'archived',
        updatedAt: new Date(),
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminProductServiceError(
      409,
      'The product changed during removal. Refresh and try again.',
    );
  }

  return {
    // "deleted" means removed from the active marketplace.
    // The historical record is intentionally retained.
    deleted: true,
    archived: true,
    permanentlyDeleted: false,
    changed: true,
    productId: _id.toHexString(),
    message:
      'Product removed from the public marketplace. Its database record, customer reviews, purchase history and private download file have been preserved.',
  };
}
