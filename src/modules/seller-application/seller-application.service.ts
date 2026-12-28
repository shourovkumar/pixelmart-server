import { ObjectId } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type {
  SellerApplicationDocument,
  SellerApplicationUserDocument,
} from './seller-application.types.js';

import type {
  SubmitSellerApplicationInput,
  UpdateSellerStoreInput,
} from './seller-application.validation.js';

export class SellerApplicationServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'SellerApplicationServiceError';
  }
}

function getMongoUserId(userId: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(userId)) {
    throw new SellerApplicationServiceError(400, 'Invalid user identifier.');
  }

  return new ObjectId(userId);
}

// Submit a new Seller Application.
export async function submitSellerApplication(userId: string, input: SubmitSellerApplicationInput) {
  const _id = getMongoUserId(userId);

  const users = database.collection<SellerApplicationUserDocument>('user');

  const existingUser = await users.findOne(
    { _id },
    {
      projection: {
        role: 1,
        accountStatus: 1,
        sellerApplication: 1,
      },
    },
  );

  if (!existingUser) {
    throw new SellerApplicationServiceError(404, 'User account was not found.');
  }

  if (existingUser.accountStatus === 'blocked') {
    throw new SellerApplicationServiceError(
      403,
      'Blocked accounts cannot submit Seller applications.',
    );
  }

  if (existingUser.role !== 'buyer') {
    throw new SellerApplicationServiceError(
      403,
      'Only Buyer accounts can apply to become Sellers.',
    );
  }

  if (existingUser.sellerApplication?.status === 'pending') {
    throw new SellerApplicationServiceError(409, 'You already have a pending Seller application.');
  }

  if (existingUser.sellerApplication?.status === 'approved') {
    throw new SellerApplicationServiceError(
      409,
      'Your Seller application has already been approved.',
    );
  }

  const now = new Date();

  const application: SellerApplicationDocument = {
    storeName: input.storeName,
    storeDescription: input.storeDescription,

    ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),

    ...(input.contactPhone ? { contactPhone: input.contactPhone } : {}),

    status: 'pending',

    appliedAt: now,

    reviewedAt: null,
    reviewedBy: null,

    rejectionReason: null,
  };

  // Atomic update: only active Buyer accounts can apply.
  // Rejected applications may be resubmitted.
  const result = await users.updateOne(
    {
      _id,
      role: 'buyer',
      accountStatus: { $ne: 'blocked' },

      $or: [{ sellerApplication: { $exists: false } }, { 'sellerApplication.status': 'rejected' }],
    },
    {
      $set: {
        sellerApplication: application,
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new SellerApplicationServiceError(
      409,
      'The application could not be submitted. Please refresh and try again.',
    );
  }

  return application;
}

// Get the authenticated user's own Seller Application.
export async function getMySellerApplication(userId: string) {
  const _id = getMongoUserId(userId);

  const users = database.collection<SellerApplicationUserDocument>('user');

  const user = await users.findOne(
    { _id },
    {
      projection: {
        role: 1,
        accountStatus: 1,
        sellerApplication: 1,
      },
    },
  );

  if (!user) {
    throw new SellerApplicationServiceError(404, 'User account was not found.');
  }

  return {
    role: user.role,
    accountStatus: user.accountStatus,
    application: user.sellerApplication ?? null,
  };
}

/**
 * Update the authenticated active Seller's public storefront settings.
 *
 * Only an approved Seller can update their own store.
 * Personal profile image, contact details and moderation data
 * are intentionally not modified.
 */
export async function updateMySellerStore(
  userId: string,
  input: UpdateSellerStoreInput,
) {
  const _id = getMongoUserId(userId);
  const users = database.collection<SellerApplicationUserDocument>('user');
  const now = new Date();

  const result = await users.updateOne(
    {
      _id,
      role: 'seller',
      accountStatus: 'active',
      'sellerApplication.status': 'approved',
    },
    {
      $set: {
        'sellerApplication.storeName': input.storeName,
        'sellerApplication.storeDescription': input.storeDescription,
        'sellerApplication.storeImage': input.storeImage || null,
        updatedAt: now,
      },
    },
  );

  if (result.matchedCount !== 1) {
    throw new SellerApplicationServiceError(
      403,
      'Only active Sellers with an approved store can update store settings.',
    );
  }

  return {
    storeName: input.storeName,
    storeDescription: input.storeDescription,
    storeImage: input.storeImage || null,
    updatedAt: now,
  };
}
