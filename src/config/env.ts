import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  PORT: z.coerce.number().int().positive().default(5000),

  CLIENT_URL: z.string().url(),

  BETTER_AUTH_URL: z.string().url(),

  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must contain at least 32 characters.'),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required.'),

  MONGODB_DB_NAME: z.string().min(1).default('pixelmart'),

  // Supabase Storage configuration.
  SUPABASE_URL: z.string().url(),

  SUPABASE_SECRET_KEY: z
    .string()
    .min(1, 'SUPABASE_SECRET_KEY is required.'),

  SUPABASE_PRODUCT_BUCKET: z
    .string()
    .min(1, 'SUPABASE_PRODUCT_BUCKET is required.'),

  // SSLCOMMERZ Sandbox / Live configuration.
  SSLCOMMERZ_STORE_ID: z
    .string()
    .trim()
    .min(1, 'SSLCOMMERZ_STORE_ID is required.'),

  SSLCOMMERZ_STORE_PASSWORD: z
    .string()
    .min(1, 'SSLCOMMERZ_STORE_PASSWORD is required.'),

  SSLCOMMERZ_MODE: z
    .enum(['sandbox', 'live'])
    .default('sandbox'),

  // Optional public Backend URL used for Gateway callbacks and IPN.
  // Falls back to BETTER_AUTH_URL when not configured.
  SSLCOMMERZ_CALLBACK_BASE_URL: z.string().url().optional(),

  // Optional OpenRouter API key.
  // Without a key, database-based recommendation fallback remains active.
  OPENROUTER_API_KEY: z
    .string()
    .trim()
    .min(1, 'OPENROUTER_API_KEY cannot be empty.')
    .optional(),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('Invalid environment configuration:');

  for (const issue of parsedEnv.error.issues) {
    console.error(
      `- ${issue.path.join('.')}: ${issue.message}`,
    );
  }

  throw new Error('Application environment validation failed.');
}

export const env = parsedEnv.data;
