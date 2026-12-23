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

  rejectionReason?: string;

  reviewedAt?: Date;

  reviewedBy?: string;

  createdAt: Date;

  updatedAt: Date;
}
