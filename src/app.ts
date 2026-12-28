import express, { type ErrorRequestHandler } from 'express';

import cors from 'cors';
import helmet from 'helmet';

import { toNodeHandler } from 'better-auth/node';

import { env } from './config/env.js';
import { auth } from './modules/auth/auth.js';

import cartRouter from './modules/cart/cart.routes.js';
import orderRouter from './modules/order/order.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import adminDashboardRoutes from './modules/dashboard/dashboard.admin.routes.js';
import adminManagementRoutes from './modules/admin-management/admin-management.routes.js';

import paymentAdminRouter from './modules/payment/payment.admin.routes.js';
import paymentRouter from './modules/payment/payment.routes.js';

import productAdminRouter from './modules/product/product.admin.routes.js';
import productRouter from './modules/product/product.routes.js';

import recommendationRouter from './modules/recommendation/recommendation.routes.js';

import sellerApplicationAdminRouter from './modules/seller-application/seller-application.admin.routes.js';
import sellerApplicationRouter from './modules/seller-application/seller-application.routes.js';

import userRouter from './modules/user/user.routes.js';
import reviewRouter from './modules/review/review.routes.js';
import showcaseRouter from './modules/showcase/showcase.routes.js';

import healthRouter from './routes/health.routes.js';

const app = express();

app.disable('x-powered-by');

// Security headers.
app.use(helmet());

// Frontend communication.
app.use(
  cors({
    origin: env.CLIENT_URL,

    credentials: true,

    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);

// Better Auth must be mounted before body parsers.
app.all('/api/auth/*splat', toNodeHandler(auth));

// Request body parsers.
app.use(express.json({ limit: '1mb' }));

app.use(
  express.urlencoded({
    extended: true,
    limit: '1mb',
  }),
);

// Health Check.
app.use('/api/health', healthRouter);

// User APIs.
app.use('/api/users', userRouter);

// Buyer Shopping Cart APIs.
app.use('/api/cart', cartRouter);

// Buyer Order APIs.
app.use('/api/orders', orderRouter);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/admin/dashboard', adminDashboardRoutes);
app.use('/api/admin/management', adminManagementRoutes);

// Buyer Payment APIs.
app.use('/api/payments', paymentRouter);

// Admin Payment Review APIs.
app.use('/api/admin/payments', paymentAdminRouter);

// Seller Product APIs.
app.use('/api/products', productRouter);

// Admin Product APIs.
app.use('/api/admin/products', productAdminRouter);

// AI Product Recommendation APIs.
app.use('/api/recommendations', recommendationRouter);

// Buyer Seller Application APIs.
app.use('/api/seller-applications', sellerApplicationRouter);

// Admin Seller Application APIs.
app.use('/api/admin/seller-applications', sellerApplicationAdminRouter);
app.use('/api/showcase', showcaseRouter);
app.use('/api/reviews', reviewRouter);

// Not Found Handler.
app.use((request, response) => {
  return response.status(404).json({
    success: false,
    message: `Route ${request.method} ${request.originalUrl} not found.`,
  });
});

// Global Error Handler.
const errorHandler: ErrorRequestHandler = (
  error,
  _request,
  response,
  _next,
) => {
  console.error('[API ERROR]', error);

  return response.status(500).json({
    success: false,

    message:
      env.NODE_ENV === 'production'
        ? 'Internal server error.'
        : error instanceof Error
          ? error.message
          : 'An unexpected error occurred.',
  });
};

app.use(errorHandler);

export { app };
