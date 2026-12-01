# Snowbridge

Snowbridge is a multi-tenant data integration control plane built as a modular monolith.

## Foundation included
- Next.js App Router, React, TypeScript, Tailwind CSS
- PostgreSQL/Prisma models for users, workspaces, memberships, connections, pipelines, runs, API keys, audit events, usage, and billing state
- Workspace membership and role-check helpers
- Auth0 SDK middleware and user provisioning
- PostgreSQL-backed durable job queue (pg-boss) and worker; Redis is not required
- Provider abstraction with an Airbyte Cloud adapter
- Stripe checkout, customer portal, and signed webhook foundation
- Initial dashboard, health endpoint, authorization tests, and CI workflow

## Local development (no Docker, no Redis)

### Prerequisites
- Node.js 20.11 or newer and npm
- PostgreSQL 14+ installed and running as a local service
- Auth0 application credentials for sign-in
- Optional Airbyte and Stripe credentials for those integrations

### Create a local PostgreSQL role and database
Run these commands in a terminal where PostgreSQL client tools are available:

```bash
createuser --login --pwprompt snowbridge
createdb --owner=snowbridge snowbridge
```

Choose a strong local password when prompted. If your PostgreSQL installation uses a different local administration account, run the equivalent `CREATE ROLE` and `CREATE DATABASE` statements using that account.

### Configure and start Snowbridge
1. Copy the example environment file: `cp .env.example .env`.
2. Set `DATABASE_URL` in `.env` to the local database, for example:

   `postgresql://snowbridge:YOUR_LOCAL_PASSWORD@localhost:5432/snowbridge?schema=public`

3. Configure Auth0 values in `.env`. Airbyte and Stripe credentials are only needed when testing those integrations. No Redis configuration or service is needed.
4. Install dependencies: `npm install`.
5. Generate the Prisma client: `npm run db:generate`.
6. Apply the Prisma schema: `npm run db:migrate`.
7. Start the web app: `npm run dev`.
8. In a second terminal, start the PostgreSQL-backed background worker: `npm run worker`.

Open `http://localhost:3000`. Health check: `GET /api/health`.

The queue uses the same PostgreSQL database configured by `DATABASE_URL`; pg-boss creates and manages its own queue tables when the application/worker starts.

### PostgreSQL maintenance
- Inspect application data with `npx prisma studio`.
- Create and apply schema changes with `npm run db:migrate`.
- Deploy committed migrations with `npm run db:deploy`.
- Back up the local database with `pg_dump -Fc -d "$DATABASE_URL" -f snowbridge.dump`.

## Security requirements
Resolve authenticated workspace membership at every service boundary before accessing tenant-owned data. Never trust client-provided workspace IDs. Keep Auth0, Airbyte, and Stripe credentials server-side. Store API keys only as hashes and display plaintext once at creation. Verify webhook signatures and avoid logging credentials or connector secrets.

## Roadmap
1. Foundation and local development
2. Auth0 authentication, user provisioning, workspace onboarding
3. Tenant-safe connection and pipeline APIs
4. Airbyte connector catalog, connection lifecycle, sync orchestration
5. Run history, observability, notifications, usage metering
6. Stripe plans, subscriptions, quotas, billing portal
7. API key lifecycle, audit trail, admin operations, automated tests, production hardening

**Status:** incremental foundation scaffold. External services require credentials. Production readiness requires completing the roadmap, adding migrations and automated tests, and validating deployment settings.
