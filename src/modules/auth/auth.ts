import { mongodbAdapter } from '@better-auth/mongo-adapter';
import { betterAuth } from 'better-auth';
import { z } from 'zod';

import { env } from '../../config/env.js';
import { database, mongoClient } from '../../database/mongodb.js';

export const auth = betterAuth({
  appName: 'PixelMart',

  baseURL: env.BETTER_AUTH_URL,

  basePath: '/api/auth',

  secret: env.BETTER_AUTH_SECRET,

  trustedOrigins: [env.CLIENT_URL],

  database: mongodbAdapter(database, {
    client: mongoClient,
  }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },

  user: {
    additionalFields: {
      role: {
        type: ['admin', 'seller', 'buyer'],
        required: false,
        defaultValue: 'buyer',
        input: false,
      },

      accountStatus: {
        type: ['active', 'blocked'],
        required: false,
        defaultValue: 'active',
        input: false,
      },

      phone: {
        type: 'string',
        required: false,
        validator: {
          input: z
            .string()
            .max(25)
            .refine(
              value =>
                value.trim() === '' ||
                (
                  /^\+?[0-9\s().-]+$/.test(value.trim()) &&
                  value.replace(/\D/g, '').length >= 7 &&
                  value.replace(/\D/g, '').length <= 15
                ),
              'Please provide a valid phone number.',
            ),
        },
      },

      bio: {
        type: 'string',
        required: false,
        validator: {
          input: z.string().max(500),
        },
      },
    },
  },
});
