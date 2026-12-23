import { randomUUID } from 'node:crypto';

import { env } from '../../config/env.js';
import { supabaseAdmin } from '../../config/supabase.js';

import type { UploadIntentInput } from './product.validation.js';

export async function createProductUploadIntent(sellerId: string, input: UploadIntentInput) {
  const extension = input.fileName.split('.').pop()?.toLowerCase();

  if (!extension) {
    throw new Error('Unable to determine the product file extension.');
  }

  // The seller ID comes from the verified Better Auth session.
  const storageKey = `products/${sellerId}/${randomUUID()}.${extension}`;

  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_PRODUCT_BUCKET)
    .createSignedUploadUrl(storageKey, {
      upsert: false,
    });

  if (error) {
    throw new Error(`Unable to create upload permission: ${error.message}`);
  }

  return {
    bucket: env.SUPABASE_PRODUCT_BUCKET,
    storageKey: data.path,
    token: data.token,
    signedUrl: data.signedUrl,
    expiresInSeconds: 7200,
    originalName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
  };
}
