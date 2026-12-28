
# PixelMart — Server

<p align="center">
  <strong>REST API for a Digital Products Marketplace</strong><br />
  Authentication, marketplace operations, orders, payments, reviews, and AI recommendations.
</p>

<p align="center">
  <a href="https://pixelmart-server-mnyp.onrender.com">Live API</a> ·
  <a href="https://pixelmart-client-coral.vercel.app/">Live Client</a> ·
  <a href="https://github.com/shourovkumar/pixelmart-server">Server Repository</a> ·
  <a href="https://github.com/shourovkumar/pixelmart-client">Client Repository</a>
</p>

---

## Overview

PixelMart Server is the backend API for the PixelMart digital products marketplace. It powers the client application and provides the server-side logic for authentication, role-based access, product workflows, shopping and order processing, payment verification, digital downloads, product reviews, and AI-powered recommendations.

The API is built with Express and TypeScript, uses MongoDB for application data, and integrates with external services for file storage, payments, and AI recommendations.

**Production API:** https://pixelmart-server-mnyp.onrender.com

**Health Check:** https://pixelmart-server-mnyp.onrender.com/api/health

## Core Capabilities

### Authentication and Authorization
- Authentication powered by Better Auth with MongoDB integration.
- Role-aware access for buyers, sellers, and administrators.
- Protected API operations based on authenticated identity and role.

### Seller and Product Management
- Seller application submission and administrative approval.
- Product submission and seller product management.
- Product moderation workflows, including approval and rejection.
- Supabase Storage integration for digital product file uploads.

### Marketplace and Recommendations
- Public product listing and product detail APIs.
- Server-managed product information and listing data.
- AI-powered recommendations through OpenRouter integration.

### Cart and Orders
- Server-side order creation and validation.
- Order item and price information validated by the backend.
- Idempotency safeguards for order creation.
- Pending-payment order lifecycle and expiration handling.
- Buyer order history and order detail operations.

### Payments and Reconciliation
- SSLCommerz payment gateway integration.
- Sandbox-mode payment configuration for development and testing.
- Payment validation and IPN processing.
- Administrative payment review and reconciliation workflows.
- Refund workflow support and audit records.

### Product Reviews
- Public access to published reviews for approved products.
- Verified-purchase review eligibility based on paid and completed orders.
- One review per eligible buyer for a product.
- Review creation, editing, and deletion by the review owner.
- Seller access to reviews on their own products.
- Administrative review moderation, including publish and hide actions.
- Product rating and review-count recalculation.

### Digital Downloads
- Protected download access for eligible buyers.
- Server-side checks before granting access to digital product files.

## Technology Stack

| Area | Technology |
| --- | --- |
| Runtime | Node.js |
| Framework | Express 5 |
| Language | TypeScript |
| Database | MongoDB |
| Authentication | Better Auth |
| Validation | Zod |
| File Storage | Supabase Storage |
| Payment Gateway | SSLCommerz |
| AI Recommendations | OpenRouter |
| Deployment | Render |

## Architecture

```text
PixelMart Client (Next.js)
          |
          | HTTPS / REST API
          v
PixelMart Server (Express / TypeScript)
          |
          +---- Better Auth
          |
          +---- MongoDB
          |
          +---- Supabase Storage
          |
          +---- SSLCommerz
          |
          +---- OpenRouter
```

The server is responsible for enforcing authorization and validating critical business rules. Client-side visibility is not considered a security boundary: access to products, orders, payments, reviews, and downloads is checked by the API.

## Getting Started

### Prerequisites

- Node.js and npm
- A MongoDB database
- Better Auth configuration
- Supabase project and storage configuration
- SSLCommerz credentials for payment testing or production
- OpenRouter API credentials for AI recommendations

### 1. Clone the Repository

```bash
git clone https://github.com/shourovkumar/pixelmart-server.git
cd pixelmart-server
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root and configure the values required by the server, including:

- Server port and frontend origin
- MongoDB connection and database configuration
- Better Auth secret and base URL
- Supabase project and storage credentials
- SSLCommerz store credentials and operating mode
- OpenRouter API credentials

Use sandbox credentials when testing payment flows. Keep all secrets in environment variables; never commit `.env` files or credentials to GitHub.

### 4. Start the Development Server

```bash
npm run dev
```

The API starts on the port configured in the environment. With the usual local PixelMart setup, the client connects to http://localhost:5000.

### 5. Build for Production

```bash
npm run build
```

## Health Check

Once the server is running, check the health endpoint:

```bash
curl http://localhost:5000/api/health
```

Production health endpoint: https://pixelmart-server-mnyp.onrender.com/api/health

## Related Repository

The frontend client is maintained separately:

- **Client:** https://github.com/shourovkumar/pixelmart-client

## Deployment

The API is deployed on Render:

- **Production API:** https://pixelmart-server-mnyp.onrender.com

Configure the production database, authentication, storage, payment, AI, and allowed-client-origin environment variables in the Render service settings. Use production payment credentials and provider-approved configuration before enabling live transactions.

## Security and Operational Notes

- Never commit database URLs, authentication secrets, storage keys, or payment credentials.
- Enforce authorization and ownership checks on the server for every protected operation.
- Validate incoming request data before processing it.
- Verify payment notifications and gateway responses before changing an order's paid or fulfilled state.
- Grant digital download access only after the backend confirms eligibility.
- Keep audit records for sensitive administrative and payment-review actions.

## Developer

**Shourov Kumar**

GitHub: https://github.com/shourovkumar

Portfolio: https://shourovkumar.com

---

<p align="center">Built as the backend of the PixelMart digital marketplace.</p>
