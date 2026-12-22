# Prowider Lead Operations

A full-stack demonstration of customer lead capture, rule-based provider allocation, quota enforcement, and signed subscription webhooks. The app uses Next.js App Router and PostgreSQL through Prisma.

## Requirements

- Node.js 20.9 or later
- PostgreSQL 14 or later
- npm

## Local setup

1. Create a PostgreSQL database named `prowider`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `WEBHOOK_SECRET`, and `TEST_TOOLS_KEY`.
3. Install packages with `npm install`.
4. Apply the schema and seed the initial services/providers:

   ```bash
   npm run db:push
   npm run db:seed
   ```

5. Start the app with `npm run dev` and open `http://localhost:3000`.

The seed creates three services and eight providers. Providers 1-4 offer Services 1 and 3; Providers 5-8 offer Services 2 and 3. The seed is safe to rerun.

## Pages

- `/` - platform overview
- `/request-service` - public enquiry form
- `/dashboard` - all provider lead views with search, service filter, pagination, quota, and three-second automatic refresh
- `/test-tools` - operator testing console. Actions require the `TEST_TOOLS_KEY` in the `x-test-tools-key` request header.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/enquiries` | Validate and save an enquiry, then allocate it transactionally. Duplicate mobile/service pairs return `409`. |
| `GET` | `/api/dashboard?q=&service=&page=` | Read provider quotas and paginated assigned leads from PostgreSQL. |
| `POST` | `/api/subscribe` | Create a pending payment. Requires test tools key. Body: `{ "providerId": 1 }`. |
| `POST` | `/api/webhook/payment-success` | Verify `x-webhook-signature` HMAC SHA-256 and record success/failure events. Body: `{ "eventId": "...", "paymentId": "...", "outcome": "success" }`. |
| `POST` | `/api/test-tools` | Protected test operations for generated leads, simulated payments, and retrying pending allocations. |

Webhook signatures are computed over the exact raw request body using `WEBHOOK_SECRET` and sent as a hex digest in `x-webhook-signature` (optionally prefixed with `sha256=`). Payment event IDs are unique in the database, so repeated events do not reset quota more than once.

## Database and allocation notes

`Service` and `Provider` are joined by `ProviderService`. `Enquiry` has a database unique constraint on `(mobile, serviceId)`. `LeadAssignment` has a unique constraint on `(enquiryId, providerId)`. `PaymentEvent` stores the idempotency key, event type, and payload.

Enquiry creation and allocation happen inside a PostgreSQL transaction. A transaction-scoped advisory lock serializes allocation decisions across app processes. Mandatory provider availability and monthly assignment counts are checked before any assignment is written. An unavailable mandatory provider leaves the enquiry pending with a reason. Eligible providers are selected using a persisted per-service rotation cursor, and each completed allocation inserts exactly three unique assignments.

Notification state is stored on each assignment. The protected test console can simulate failed delivery and retry those outbox records; it marks the retry complete without sending email because no mail provider credentials were supplied.

## Deployment

Deploy to a Node-compatible host such as Render, Railway, or Vercel with a managed PostgreSQL instance. Set `DATABASE_URL`, `WEBHOOK_SECRET`, and `TEST_TOOLS_KEY` in the deployment environment. Run `npm run db:push` and `npm run db:seed` once against the production database, then run `npm run build` and `npm start` (or the host's Next.js deployment preset).

No hosted database credentials or deployment account were provided in this workspace, so the repository is ready for deployment but does not include a live demo URL.
