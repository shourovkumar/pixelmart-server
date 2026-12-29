import type {
  Document,
  ObjectId,
} from 'mongodb';

export interface BuyerDownloadEventDocument extends Document {
  _id?: ObjectId;
  buyerId: string;
  orderId: string;
  productId: string;
  orderNumber: string;
  productName: string;
  fileName: string;
  sizeBytes: number;
  createdAt: Date;
}
