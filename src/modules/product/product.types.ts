import type { ObjectId } from 'mongodb';

import type {
  ProductCategory,
  ProductStatus,
} from './product.constants.js';

export interface ProductFile {
  storageKey: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
}

export type ProductReviewStatus = 'published' | 'hidden';

export interface ProductReview {
  id: string;
  userId: string;
  buyerName: string;
  rating: number;
  comment: string;
  verifiedPurchase: true;
  status: ProductReviewStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductDocument {
  _id?: ObjectId;

  name: string;

  category: ProductCategory;

  shortDescription: string;

  description: string;

  thumbnailUrl: string;

  previewImages: string[];

  file: ProductFile;

  fileType: string;

  fileSize: number;

  regularPrice: number;

  discountPrice?: number;

  tags: string[];

  sellerId: string;

  sellerName: string;

  status: ProductStatus;

  totalSales: number;

  averageRating: number;

  reviewCount: number;

  /**
   * Incremented inside Order creation transactions.
   * Serializes Checkout against concurrent Product lifecycle changes.
   */
  checkoutGuardVersion?: number;

  reviews?: ProductReview[];

  rejectionReason?: string;

  reviewedAt?: Date;

  reviewedBy?: string;

  createdAt: Date;

  updatedAt: Date;
}
