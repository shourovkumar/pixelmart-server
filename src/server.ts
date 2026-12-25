import { app } from './app.js';

import { env } from './config/env.js';

import {
  closeDatabase,
  connectToDatabase,
} from './database/mongodb.js';

import {
  ensureOrderIndexes,
} from './modules/order/order.indexes.js';

async function startServer(): Promise<void> {
  try {
    // Connect to MongoDB before accepting requests.
    await connectToDatabase();

    // Initialize Order indexes before accepting Checkout requests.
    await ensureOrderIndexes();

    const httpServer = app.listen(env.PORT, () => {
      console.log('------------------------------------');
      console.log('PixelMart API Server Started');
      console.log(`Environment: ${env.NODE_ENV}`);
      console.log(`Port: ${env.PORT}`);
      console.log(`API: http://localhost:${env.PORT}`);
      console.log(`Health: http://localhost:${env.PORT}/api/health`);
      console.log('------------------------------------');
    });

    httpServer.on('error', async error => {
      console.error('HTTP Server Error:', error);

      await closeDatabase();

      process.exitCode = 1;
    });

    const shutdown = (signal: string): void => {
      console.log(`\n${signal} received. Shutting down...`);

      httpServer.close(error => {
        if (error) {
          console.error('HTTP Server shutdown error:', error);
          process.exitCode = 1;
        }

        void closeDatabase().catch(databaseError => {
          console.error('Database shutdown error:', databaseError);

          process.exitCode = 1;
        });
      });
    };

    process.once('SIGINT', () => shutdown('SIGINT'));

    process.once('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('Failed to start PixelMart API:', error);

    await closeDatabase();

    process.exitCode = 1;
  }
}

void startServer();
