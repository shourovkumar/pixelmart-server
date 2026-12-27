# PixelMart — Server

PixelMart Server is the REST API for the PixelMart digital product marketplace. It handles authentication, role-based authorization, marketplace products, shopping carts, orders, payment processing, seller operations, administration, and protected downloads.

## Features

- Better Auth email/password authentication with buyer, seller, and admin roles.
- MongoDB persistence.
- Role-based and ownership-based API authorization.
- Public product listing, search, sorting, filtering, and pagination.
- Seller product submission and admin moderation.
- Supabase signed upload and protected download workflows.
- Buyer cart and order management.
- Server-side price calculation and order snapshots.
- SSLCommerz payment sessions, callbacks, IPN validation, and payment review workflows.
- Payment reconciliation and refund review operations.
- Seller sales and earnings analytics.
- Admin marketplace analytics, user management, and order management.
- Optional AI product recommendations through OpenRouter.
- Helmet security headers, CORS, request validation, and centralized error handling.
- Automatic pending-order expiration scheduler.

## Technology Stack

- Node.js
- Express 5
- TypeScript
- MongoDB Node.js Driver
- Better Auth
- Zod
- Supabase JavaScript client
- SSLCommerz

## Requirements

- Node.js 20.9 or newer.
- npm.
- MongoDB database, such as MongoDB Atlas.
- Supabase project with a private Storage bucket.
- SSLCommerz sandbox credentials for payment configuration.
- OpenRouter API key is optional.

## Local Development

### 1. Clone the repository

~~~bash
git clone https://github.com/shourovkumar/pixelmart-server.git
cd pixelmart-server
~~~

### 2. Install dependencies

~~~bash
npm install
~~~

### 3. Create the environment file

~~~bash
cp .env.example .env
~~~

Edit the root .env file. Do not put the server environment file inside src.

### 4. Configure environment variables

| Variable | Required | Description |
| --- | --- | --- |
| NODE_ENV | No | development, test, or production. Defaults to development. |
| PORT | No | API port. Defaults to 5000. Hosting platforms may provide this automatically. |
| CLIENT_URL | Yes | Exact frontend origin allowed by CORS and Better Auth. |
| BETTER_AUTH_URL | Yes | Public base URL of this backend. Use http://localhost:5000 locally. |
| BETTER_AUTH_SECRET | Yes | Random secret with at least 32 characters. |
| MONGODB_URI | Yes | MongoDB connection string. |
| MONGODB_DB_NAME | No | Database name. Defaults to pixelmart. |
| SUPABASE_URL | Yes | Supabase project URL. |
| SUPABASE_SECRET_KEY | Yes | Server-only Supabase secret key. Never expose it to the browser. |
| SUPABASE_PRODUCT_BUCKET | Yes | Storage bucket name. Use pixelmart-products for this project. |
| SSLCOMMERZ_STORE_ID | Yes | SSLCommerz sandbox or live store ID. |
| SSLCOMMERZ_STORE_PASSWORD | Yes | SSLCommerz sandbox or live store password. |
| SSLCOMMERZ_MODE | No | sandbox or live. Defaults to sandbox. |
| SSLCOMMERZ_CALLBACK_BASE_URL | No | Public backend URL used to build gateway callbacks. Falls back to BETTER_AUTH_URL. |
| OPENROUTER_API_KEY | No | Enables OpenRouter AI recommendations. Database-based recommendations remain available without it. |

The application validates required environment variables during startup. Replace all example credentials before using external integrations.

### 5. Configure MongoDB

Create a MongoDB database and provide its connection string in MONGODB_URI.

For MongoDB Atlas:
- Create a database user.
- Configure Network Access for the backend host.
- Use the correct database name in MONGODB_DB_NAME.
- URL-encode special characters in the database username or password when required.

### 6. Configure Supabase Storage

1. Create or select the Supabase project.
2. Create a private Storage bucket named pixelmart-products.
3. Set SUPABASE_URL to the project URL.
4. Set SUPABASE_SECRET_KEY to the server-side secret key.
5. Set SUPABASE_PRODUCT_BUCKET=pixelmart-products.

The secret key belongs only in the backend environment. Never commit it or expose it through a NEXT_PUBLIC_ variable.

### 7. Configure SSLCommerz

Use sandbox store credentials while testing.

Set:
- SSLCOMMERZ_STORE_ID
- SSLCOMMERZ_STORE_PASSWORD
- SSLCOMMERZ_MODE=sandbox

For gateway callbacks and IPN testing, the backend must be reachable through a public HTTPS URL. When using a tunnel or deployed backend, configure SSLCOMMERZ_CALLBACK_BASE_URL with that public backend URL.

Do not switch to live mode until the live merchant credentials, callback URLs, and payment workflows have been verified.

### 8. Start the API

~~~bash
npm run dev
~~~

The API runs on http://localhost:5000 by default.

Check the health endpoint:

~~~bash
curl http://localhost:5000/api/health
~~~

## Available Scripts

| Command | Description |
| --- | --- |
| npm run dev | Start the development server with file watching. |
| npm run typecheck | Run TypeScript checks without emitting files. |
| npm run build | Compile the server into the dist directory. |
| npm start | Run the compiled production server. |

## API Route Groups

| Base path | Purpose |
| --- | --- |
| /api/health | Health check. |
| /api/auth | Better Auth authentication endpoints. |
| /api/users | User profile and account endpoints. |
| /api/products | Public and seller product endpoints. |
| /api/admin/products | Admin product moderation. |
| /api/cart | Buyer shopping cart. |
| /api/orders | Buyer order creation, history, details, and downloads. |
| /api/payments | Payment sessions, callbacks, and IPN. |
| /api/admin/payments | Admin payment reviews and reconciliation. |
| /api/dashboard | Seller dashboard and sales analytics. |
| /api/admin/dashboard | Admin marketplace analytics. |
| /api/admin/management | Admin user and order management. |
| /api/recommendations | Product recommendations. |
| /api/seller-applications | Seller application operations. |
| /api/admin/seller-applications | Admin seller application review. |

Protected endpoints enforce authentication and the required role or resource ownership. The frontend must not be treated as an authorization boundary.

## Production Deployment — Render Example

The API can be deployed as a Node.js web service.

1. Create a new Web Service using the pixelmart-server GitHub repository.
2. Set the root directory to the repository root.
3. Use the following build command:

~~~bash
npm install && npm run build
~~~

4. Use the following start command:

~~~bash
npm start
~~~

5. Configure the health check path as:

~~~text
/api/health
~~~

6. Add the server environment variables in the hosting dashboard.

For production:
- NODE_ENV=production
- CLIENT_URL must be the exact deployed frontend origin.
- BETTER_AUTH_URL must be the public backend HTTPS URL.
- BETTER_AUTH_SECRET must be a strong random secret of at least 32 characters.
- MONGODB_URI must point to the production database.
- Configure the correct Supabase project and private bucket.
- Use the intended SSLCommerz credentials and mode.
- Set SSLCOMMERZ_CALLBACK_BASE_URL to the public backend URL when required.
- Do not hardcode PORT if the hosting platform provides it.

The frontend must set NEXT_PUBLIC_API_URL to the deployed backend base URL. Do not append /api to that value.

## Security Checklist

- Never commit .env files or real credentials.
- Use a strong, unique BETTER_AUTH_SECRET.
- Keep Supabase secret keys on the server only.
- Keep SSLCommerz store passwords on the server only.
- Restrict MongoDB network access to trusted hosts where possible.
- Use HTTPS for production.
- Set CLIENT_URL to the exact trusted frontend origin.
- Keep SSLCommerz in sandbox mode until live payment readiness has been verified.
- Review server logs and payment reconciliation records before manually resolving payment issues.

## Related Repository

Frontend:
https://github.com/shourovkumar/pixelmart-client

## License

This project is developed as a digital product marketplace assignment and portfolio project.
