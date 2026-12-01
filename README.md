# Snowbridge

Snowbridge is a multi-tenant data integration control plane built as a modular monolith.

## Foundation included
- Next.js App Router, React, TypeScript, Tailwind CSS
- PostgreSQL/Prisma models for users, workspaces, memberships, connections, pipelines, runs, and API keys
- Workspace membership and role-check helpers
- Auth0 SDK middleware
- Redis/BullMQ queue and worker entry point
- Provider abstraction with an Airbyte Cloud adapter
- Initial dashboard and health endpoint
- Docker Compose for local PostgreSQL and Redis

## Quick start
1. Install Node.js 20.11+ and Docker.
2. Copy `.env.example` to `.env` and configure values.
3. Start services: `docker compose up -d`.
4. Install: `npm install`.
5. Generate Prisma client: `npm run db:generate`.
6. Apply schema: `npm run db:migrate`.
7. Run web app: `npm run dev`.
8. Run worker separately: `npm run worker`.

Health: `GET /api/health`.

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

**Status:** foundation scaffold. External services require credentials. Production readiness requires completing the roadmap, adding migrations and automated tests, and validating deployment settings.
