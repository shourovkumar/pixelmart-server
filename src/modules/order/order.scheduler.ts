import { expirePendingOrders } from '../payment/payment.expiration.service.js';

const ORDER_EXPIRATION_CHECK_INTERVAL_MS = 60 * 1000;

let schedulerInterval: ReturnType<typeof setInterval> | null = null;

let activeCheck: Promise<void> | null = null;

// Run one expiration check at a time.
async function runExpirationCheck(): Promise<void> {
  if (activeCheck) {
    return activeCheck;
  }

  const check = (async () => {
    try {
      const expiredCount = await expirePendingOrders();

      if (expiredCount > 0) {
        console.log(
          `[ORDER EXPIRATION] ${expiredCount} Order(s) and their unfinished Payment Attempt(s) marked as expired.`,
        );
      }
    } catch (error) {
      // Expiration failure should not crash the API server.
      console.error('[ORDER EXPIRATION] Scheduled check failed:', error);
    }
  })();

  activeCheck = check;

  try {
    await check;
  } finally {
    if (activeCheck === check) {
      activeCheck = null;
    }
  }
}

// Start the scheduler after MongoDB has connected.
export async function startOrderExpirationScheduler(): Promise<void> {
  if (schedulerInterval !== null) {
    return;
  }

  // Check immediately on startup.
  await runExpirationCheck();

  // Continue checking every 60 seconds.
  schedulerInterval = setInterval(() => {
    void runExpirationCheck();
  }, ORDER_EXPIRATION_CHECK_INTERVAL_MS);

  console.log('Order expiration scheduler started. Check interval: 60 seconds.');
}

// Stop the scheduler and finish any active database check.
export async function stopOrderExpirationScheduler(): Promise<void> {
  if (schedulerInterval !== null) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;

    console.log('Order expiration scheduler stopped.');
  }

  if (activeCheck) {
    await activeCheck;
  }
}
