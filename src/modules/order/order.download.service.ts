import { ObjectId } from 'mongodb';

import { env } from '../../config/env.js';
import { supabaseAdmin } from '../../config/supabase.js';
import { database } from '../../database/mongodb.js';

import type { OrderDocument } from './order.types.js';
import type { BuyerDownloadEventDocument } from './order.download.types.js';

const orders = database.collection<OrderDocument>('orders');

const downloadEvents =
  database.collection<BuyerDownloadEventDocument>(
    'buyer_download_events',
  );

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

// Signed URLs are short-lived and generated only after
// validating the authenticated Buyer's completed purchase.
const BUYER_DOWNLOAD_URL_TTL_SECONDS = 60;

export class BuyerOrderDownloadServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'BuyerOrderDownloadServiceError';
  }
}

function getValidatedObjectId(
  value: string,
  label: string,
): ObjectId {
  if (
    typeof value !== 'string' ||
    !OBJECT_ID_PATTERN.test(value)
  ) {
    throw new BuyerOrderDownloadServiceError(
      400,
      `Invalid ${label}.`,
    );
  }

  return new ObjectId(value);
}

// Remove dangerous control characters and path separators
// from the download filename before passing it to Storage.
function sanitizeDownloadFilename(
  filename: string,
): string {
  const sanitized = filename
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/]/g, '_')
    .replace(/[";]/g, '_')
    .trim()
    .slice(0, 180);

  return sanitized || 'download';
}

// Generate a temporary download URL for one Product
// contained in the authenticated Buyer's own Order.
export async function createBuyerOrderProductDownloadLink(
  userId: string,
  orderId: string,
  productId: string,
): Promise<{
  downloadUrl: string;
  expiresInSeconds: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}> {
  const buyerObjectId = getValidatedObjectId(
    userId,
    'authenticated Buyer identifier',
  );

  const orderObjectId = getValidatedObjectId(
    orderId,
    'Order identifier',
  );

  const productObjectId = getValidatedObjectId(
    productId,
    'Product identifier',
  );

  const buyerId = buyerObjectId.toHexString();

  // The ownership condition is part of the database query.
  // A Buyer cannot retrieve another Buyer's Order.
  const order = await orders.findOne({
    _id: orderObjectId,
    'buyer.userId': buyerId,
  });

  if (!order) {
    throw new BuyerOrderDownloadServiceError(
      404,
      'Order was not found.',
    );
  }

  // A fully refunded Order must never receive a new
  // private download URL.
  if (
    order.paymentStatus === 'refunded' ||
    order.orderStatus === 'refunded'
  ) {
    throw new BuyerOrderDownloadServiceError(
      403,
      'Download access is unavailable because this Order has been fully refunded.',
    );
  }

  // Both conditions are required.
  // A successful Payment alone is not sufficient if
  // the Order is not in its completed state.
  if (
    order.paymentStatus !== 'paid' ||
    order.orderStatus !== 'completed'
  ) {
    throw new BuyerOrderDownloadServiceError(
      403,
      'Download is available only for successfully paid and completed Orders.',
    );
  }

  // Always use the immutable Product snapshot stored
  // inside the Buyer's Order, not request-supplied paths.
  const matchingItems = order.items.filter(
    item => item.productId === productObjectId.toHexString(),
  );

  if (matchingItems.length === 0) {
    throw new BuyerOrderDownloadServiceError(
      404,
      'This Product was not found in the specified Order.',
    );
  }

  if (matchingItems.length !== 1) {
    throw new BuyerOrderDownloadServiceError(
      409,
      'The Order contains an ambiguous Product record. Download is blocked.',
    );
  }

  const purchasedItem = matchingItems[0];

  if (!purchasedItem) {
    throw new BuyerOrderDownloadServiceError(
      404,
      'This Product was not found in the specified Order.',
    );
  }

  const file = purchasedItem.file;

  if (
    !file ||
    typeof file.storageKey !== 'string' ||
    !file.storageKey.trim() ||
    typeof file.originalName !== 'string' ||
    !file.originalName.trim() ||
    typeof file.contentType !== 'string' ||
    !file.contentType.trim() ||
    !Number.isSafeInteger(file.sizeBytes) ||
    file.sizeBytes <= 0
  ) {
    throw new BuyerOrderDownloadServiceError(
      409,
      'The purchased Product does not contain valid private file information.',
    );
  }

  const safeFilename = sanitizeDownloadFilename(
    file.originalName,
  );

  // Generate the URL from the server-side private bucket.
  // The actual Storage Key is never returned to the Buyer.
  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_PRODUCT_BUCKET)
    .createSignedUrl(
      file.storageKey,
      BUYER_DOWNLOAD_URL_TTL_SECONDS,
      {
        download: safeFilename,
      },
    );

  if (error || !data?.signedUrl) {
    throw new BuyerOrderDownloadServiceError(
      502,
      'Unable to generate the private Product download link.',
    );
  }

  // Record the successful issuance of a private download link.
  // This event does not claim that the browser completed the file transfer.
  // Do not expose the signed URL if the activity cannot be recorded.
  try {
    await downloadEvents.insertOne({
      buyerId,
      orderId: orderObjectId.toHexString(),
      productId: productObjectId.toHexString(),
      orderNumber: order.orderNumber,
      productName: purchasedItem.productName,
      fileName: safeFilename,
      sizeBytes: file.sizeBytes,
      createdAt: new Date(),
    });
  } catch {
    throw new BuyerOrderDownloadServiceError(
      503,
      'Unable to record download activity. Please try again.',
    );
  }

  return {
    downloadUrl: data.signedUrl,
    expiresInSeconds: BUYER_DOWNLOAD_URL_TTL_SECONDS,
    fileName: safeFilename,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
  };
}
