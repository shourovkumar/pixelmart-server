import type {
  Document,
  ObjectId,
} from 'mongodb';

import type { ProductDocument } from '../product/product.types.js';

export interface CartEntryDocument {
  productId: string;
  addedAt: Date;
}

export interface UserCartDocument extends Document {
  cart?: CartEntryDocument[];
}

export type StoredCartProduct = ProductDocument & {
  _id: ObjectId;
};
