import { app } from './app.js';

import { env } from './config/env.js';

import {
  closeDatabase,
  connectToDatabase,
} from './database/mongodb.js';

import {
  ensureOrderIndexes,
} from './modules/order/order.indexes.js';

import {
  ensurePaymentIndexes,
} from './modules/payment/payment.indexes.js';

import {
  ensureBuyerDownloadIndexes,
} from './modules/order/order.download.indexes.js';

import {
  startOrderExpirationScheduler,
  stopOrderExpirationScheduler,
} from './modules/order/order.scheduler.js';

async function startServer(): Promise<void> {
  try {
    // Connect to MongoDB before accepting requests.
    await connectToDatabase();

    // Initialize Order indexes before accepting Checkout requests.
    await ensureOrderIndexes();

    // Initialize Payment indexes before accepting Payment requests.
    await ensurePaymentIndexes();

    // Initialize Buyer Download Event indexes before accepting requests.
    await ensureBuyerDownloadIndexes();

    // Start automatic expiration after MongoDB is ready.
    await startOrderExpirationScheduler();

    const httpServer = app.listen(env.PORT, () => {
      console.log('------------------------------------');
      console.log('PixelMart API Server Started');
      console.log(`Environment: ${env.NODE_ENV}`);
      console.log(`Port: ${env.PORT}`);
      console.log(`API: http://localhost:${env.PORT}`);
      console.log(`Health: http://localhost:${env.PORT}/api/health`);
      console.log('Order expiration: Active');
      console.log('Order expiration interval: 60 seconds');
      console.log('Payment database: Ready');
      console.log('------------------------------------');
    });

    httpServer.on('error', async error => {
      console.error('HTTP Server Error:', error);

      await stopOrderExpirationScheduler();
      await closeDatabase();

      process.exitCode = 1;
    });

    const shutdown = (signal: string): void => {
      console.log(`\n${signal} received. Shutting down...`);

      httpServer.close(async error => {
        if (error) {
          console.error('HTTP Server shutdown error:', error);
          process.exitCode = 1;
        }

        try {
          // Stop scheduled jobs before closing MongoDB.
          await stopOrderExpirationScheduler();

          await closeDatabase();
        } catch (shutdownError) {
          console.error('Server shutdown error:', shutdownError);

          process.exitCode = 1;
        }
      });
    };

    process.once('SIGINT', () => shutdown('SIGINT'));

    process.once('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('Failed to start PixelMart API:', error);

    await stopOrderExpirationScheduler();

    await closeDatabase();

    process.exitCode = 1;
  }
}

void startServer();
