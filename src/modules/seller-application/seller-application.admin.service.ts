import { ObjectId, type Filter } from 'mongodb';

import { database } from '../../database/mongodb.js';

import type { SellerApplicationUserDocument } from './seller-application.types.js';

import type {
  ListSellerApplicationsInput,
  RejectSellerApplicationInput,
} from './seller-application.admin.validation.js';

export class AdminSellerApplicationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AdminSellerApplicationError';
  }
}

function getObjectId(value: string): ObjectId {
  if (!/^[a-f\d]{24}$/i.test(value)) {
    throw new AdminSellerApplicationError(400, 'Invalid user identifier.');
  }

  return new ObjectId(value);
}

function formatApplication(user: SellerApplicationUserDocument) {
  const application = user.sellerApplication;

  if (!application) {
    return null;
  }

  return {
    userId: user._id.toString(),

    applicant: {
      name: user.name,
      email: user.email,
      role: user.role,
      accountStatus: user.accountStatus,
    },

    application: {
      storeName: application.storeName,
      storeDescription: application.storeDescription,
      contactEmail: application.contactEmail ?? null,
      contactPhone: application.contactPhone ?? null,
      status: application.status,
      appliedAt: application.appliedAt,
      reviewedAt: application.reviewedAt,
      reviewedBy: application.reviewedBy,
      rejectionReason: application.rejectionReason,
    },
  };
}

async function getReviewCandidate(userId: string) {
  const _id = getObjectId(userId);

  const users = database.collection<SellerApplicationUserDocument>('user');

  const user = await users.findOne(
    { _id },
    {
      projection: {
        name: 1,
        email: 1,
        role: 1,
        accountStatus: 1,
        sellerApplication: 1,
      },
    },
  );

  if (!user) {
    throw new AdminSellerApplicationError(404, 'User account was not found.');
  }

  if (!user.sellerApplication) {
    throw new AdminSellerApplicationError(404, 'Seller application was not found.');
  }

  if (user.accountStatus !== 'active') {
    throw new AdminSellerApplicationError(403, 'Blocked accounts cannot be approved as Sellers.');
  }

  if (user.role !== 'buyer') {
    throw new AdminSellerApplicationError(
      409,
      'Only Buyer accounts with a pending application can be reviewed.',
    );
  }

  if (user.sellerApplication.status !== 'pending') {
    throw new AdminSellerApplicationError(
      409,
      'This Seller application has already been reviewed.',
    );
  }

  return { user, _id, users };
}

// List seller applications for Admin.
export async function listSellerApplications(input: ListSellerApplicationsInput) {
  const users = database.collection<SellerApplicationUserDocument>('user');

  const filter: Filter<SellerApplicationUserDocument> =
    input.status === 'all'
      ? {
          sellerApplication: { $exists: true },
        }
      : {
          'sellerApplication.status': input.status,
        };

  const skip = (input.page - 1) * input.limit;

  const [records, total] = await Promise.all([
    users
      .find(filter, {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          accountStatus: 1,
          sellerApplication: 1,
        },
      })
      .sort({ 'sellerApplication.appliedAt': -1 })
      .skip(skip)
      .limit(input.limit)
      .toArray(),

    users.countDocuments(filter),
  ]);

  return {
    applications: records.map(formatApplication).filter(item => item !== null),

    pagination: {
      total,
      currentPage: input.page,
      pageSize: input.limit,
      totalPages: Math.ceil(total / input.limit),
    },
  };
}

// Approve a pending Seller application.
export async function approveSellerApplication(adminId: string, targetUserId: string) {
  if (adminId === targetUserId) {
    throw new AdminSellerApplicationError(403, 'You cannot approve your own Seller application.');
  }

  const { user, _id, users } = await getReviewCandidate(targetUserId);

  const now = new Date();

  // Atomic update: only an active Buyer with a pending application
  // can become a Seller.
  const result = await users.updateOne(
    {
      _id,
      role: 'buyer',
      accountStatus: 'active',
      'sellerApplication.status': 'pending',
    },
    {
      $set: {
        role: 'seller',
        'sellerApplication.status': 'approved',
        'sellerApplication.reviewedAt': now,
        'sellerApplication.reviewedBy': adminId,
        'sellerApplication.rejectionReason': null,
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminSellerApplicationError(
      409,
      'The application changed before approval. Refresh and try again.',
    );
  }

  const updatedUser = await users.findOne({ _id });

  if (!updatedUser) {
    throw new Error('Approved user could not be retrieved.');
  }

  return {
    ...formatApplication(updatedUser),
    previousStatus: user.sellerApplication?.status,
  };
}

// Reject a pending Seller application.
export async function rejectSellerApplication(
  adminId: string,
  targetUserId: string,
  input: RejectSellerApplicationInput,
) {
  if (adminId === targetUserId) {
    throw new AdminSellerApplicationError(403, 'You cannot reject your own Seller application.');
  }

  const { _id, users } = await getReviewCandidate(targetUserId);

  const now = new Date();

  // Rejection preserves the Buyer role.
  const result = await users.updateOne(
    {
      _id,
      role: 'buyer',
      accountStatus: 'active',
      'sellerApplication.status': 'pending',
    },
    {
      $set: {
        'sellerApplication.status': 'rejected',
        'sellerApplication.reviewedAt': now,
        'sellerApplication.reviewedBy': adminId,
        'sellerApplication.rejectionReason': input.reason,
        updatedAt: now,
      },
    },
  );

  if (result.modifiedCount !== 1) {
    throw new AdminSellerApplicationError(
      409,
      'The application changed before rejection. Refresh and try again.',
    );
  }

  const updatedUser = await users.findOne({ _id });

  if (!updatedUser) {
    throw new Error('Rejected application could not be retrieved.');
  }

  return formatApplication(updatedUser);
}
