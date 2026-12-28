import type { ObjectId } from 'mongodb';

export type SellerApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface SellerApplicationDocument {
  storeName: string;
  storeDescription: string;
  storeImage?: string | null;

  contactEmail?: string;
  contactPhone?: string;

  status: SellerApplicationStatus;

  appliedAt: Date;

  reviewedAt: Date | null;
  reviewedBy: string | null;

  rejectionReason: string | null;
}

export interface SellerApplicationUserDocument {
  _id: ObjectId;

  name: string;
  email: string;

  role: 'admin' | 'seller' | 'buyer';

  accountStatus: 'active' | 'blocked';

  sellerApplication?: SellerApplicationDocument;

  updatedAt?: Date;
}
