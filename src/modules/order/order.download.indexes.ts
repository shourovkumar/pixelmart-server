import { database } from '../../database/mongodb.js';

import type { BuyerDownloadEventDocument } from './order.download.types.js';

export async function ensureBuyerDownloadIndexes(): Promise<void> {
  const downloadEvents =
    database.collection<BuyerDownloadEventDocument>(
      'buyer_download_events',
    );

  await downloadEvents.createIndex(
    {
      buyerId: 1,
      createdAt: -1,
    },
    {
      name: 'buyer_download_history',
    },
  );

  await downloadEvents.createIndex(
    {
      orderId: 1,
      productId: 1,
      createdAt: -1,
    },
    {
      name: 'buyer_order_download_history',
    },
  );

  console.log(
    'Buyer Download Event indexes initialized successfully.',
  );
}
