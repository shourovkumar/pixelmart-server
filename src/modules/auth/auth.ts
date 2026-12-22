import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from 'better-auth';
import { env } from '../../config/env.js';
import { database, mongoClient } from "../../database/mongodb.js";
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
    },
  },
});
