import 'dotenv/config';

import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { ObjectId } from 'mongodb';

import { database, mongoClient } from '../database/mongodb.js';

interface BootstrapUser {
  _id: ObjectId;
  name?: string;
  email: string;
  role: 'admin' | 'seller' | 'buyer';
  accountStatus: 'active' | 'blocked';
  sellerApplication?: {
    status?: string;
  };
}

async function bootstrapAdmin(): Promise<void> {
  const readline = createInterface({ input, output });

  let connected = false;

  try {
    await mongoClient.connect();
    connected = true;

    const users = database.collection<BootstrapUser>('user');

    console.log('\n----- PIXELMART FIRST ADMIN BOOTSTRAP -----');
    console.log('Database:', database.databaseName);

    // This utility only works when no Admin exists.
    const existingAdminCount = await users.countDocuments({
      role: 'admin',
    });

    if (existingAdminCount > 0) {
      throw new Error(
        'Bootstrap blocked: An Admin account already exists.',
      );
    }

    const email = (
      await readline.question('\nEnter the dedicated Admin account email: ')
    )
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Please provide a valid email address.');
    }

    // Case-insensitive exact email lookup.
    const candidate = await users.findOne({
      $expr: {
        $eq: [{ $toLower: '$email' }, email],
      },
    });

    if (!candidate) {
      throw new Error(
        'Account not found. Register this account before running bootstrap.',
      );
    }

    if (candidate.role !== 'buyer') {
      throw new Error(
        'Only a Buyer account can be promoted during first Admin bootstrap.',
      );
    }

    if (candidate.accountStatus !== 'active') {
      throw new Error('Blocked or inactive accounts cannot become Admin.');
    }

    if (candidate.sellerApplication) {
      throw new Error(
        'Use a dedicated account without a Seller Application.',
      );
    }

    console.log('\nCandidate account verified.');
    console.log('Role:', candidate.role);
    console.log('Account status:', candidate.accountStatus);

    const confirmation = await readline.question(
      '\nType MAKE ADMIN to confirm promotion: ',
    );

    if (confirmation.trim() !== 'MAKE ADMIN') {
      console.log('\nBootstrap cancelled. No account was changed.');
      return;
    }

    // Recheck immediately before promotion.
    const finalAdminCount = await users.countDocuments({
      role: 'admin',
    });

    if (finalAdminCount > 0) {
      throw new Error(
        'Bootstrap blocked: An Admin account now exists.',
      );
    }

    // Atomic update: only the verified active Buyer can be promoted.
    const result = await users.updateOne(
      {
        _id: candidate._id,
        role: 'buyer',
        accountStatus: 'active',
        sellerApplication: { $exists: false },
      },
      {
        $set: {
          role: 'admin',
          updatedAt: new Date(),
        },
      },
    );

    if (result.modifiedCount !== 1) {
      throw new Error(
        'Admin promotion failed. The account may have changed.',
      );
    }

    console.log('\n----------------------------------------');
    console.log('FIRST ADMIN CREATED SUCCESSFULLY!');
    console.log('Admin role: admin');
    console.log('Account status: active');
    console.log('----------------------------------------\n');
  } finally {
    readline.close();

    if (connected) {
      await mongoClient.close();
    }
  }
}

bootstrapAdmin().catch((error: unknown) => {
  console.error(
    '\nAdmin bootstrap failed:',
    error instanceof Error ? error.message : error,
  );

  process.exitCode = 1;
});
