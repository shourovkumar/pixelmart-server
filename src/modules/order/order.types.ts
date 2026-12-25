import type {
  Document,
  ObjectId,
} from 'mongodb';

import type {
  OrderStatus,
  PaymentStatus,
} from './order.constants.js';

export interface OrderBuyerSnapshot {
  userId: string;
  name: string;
  email: string;
}

export interface OrderSellerSnapshot {
  sellerId: string;
  sellerName: string;
}

export interface OrderProductFileSnapshot {
  storageKey: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
}

export interface OrderItemDocument {
  productId: string;

  productName: string;

  category: string;

  shortDescription: string;

  thumbnailUrl: string;

  fileType: string;

  file: OrderProductFileSnapshot;

  seller: OrderSellerSnapshot;

  quantity: 1;

  regularUnitPrice: number;

  discountUnitPrice: number | null;

  unitPrice: number;

  lineTotal: number;

  commissionRateBasisPoints: number;

  platformCommission: number;

  sellerEarnings: number;
}

export interface OrderPaymentDetails {
  provider: string | null;

  transactionId: string | null;

  paidAt: Date | null;
}

export interface OrderDocument extends Document {
  _id: ObjectId;

  orderNumber: string;

  buyer: OrderBuyerSnapshot;

  items: OrderItemDocument[];

  itemCount: number;

  currency: 'USD';

  subtotal: number;

  platformCommission: number;

  sellerEarnings: number;

  total: number;

  orderStatus: OrderStatus;

  paymentStatus: PaymentStatus;

  payment: OrderPaymentDetails;

  idempotencyKey: string;

  cartFingerprint: string;

  createdAt: Date;

  updatedAt: Date;

  expiresAt: Date;
}
