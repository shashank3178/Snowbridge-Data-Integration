# Snowbridge

Snowbridge is a multi-tenant data integration control plane built as a modular monolith on top of Airbyte.

## Foundation included
- Next.js App Router, React, TypeScript, Tailwind CSS
- PostgreSQL/Prisma models for users, workspaces, memberships, connections, pipelines, runs, API keys, audit events, usage, billing state, and provider deployments
- Workspace membership and role-check helpers
- Auth0 SDK middleware and user provisioning
- PostgreSQL-backed durable job queue (pg-boss) and worker; Redis is not required
- Airbyte Cloud provider adapter with encrypted workspace-scoped credentials and connectivity verification
- Stripe checkout, customer portal, and signed webhook foundation
- Initial dashboard, health endpoint, authorization tests, and CI workflow

## Local development (no Docker, no Redis)

### Prerequisites
- Node.js 20.11 or newer and npm
- PostgreSQL 14+ installed and running as a local service
- Auth0 application credentials for sign-in
- An Airbyte Cloud workspace and API application credentials to test the Airbyte provider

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

3. Configure Auth0 values in `.env`. Generate the credential encryption key with `openssl rand -base64 32` and set `AIRBYTE_CREDENTIALS_ENCRYPTION_KEY`. Do not commit `.env` or real credentials.
4. Install dependencies: `npm install`.
5. Generate the Prisma client: `npm run db:generate`.
6. Apply committed migrations: `npm run db:deploy` (use `npm run db:migrate` when creating a new local migration).
7. Optionally seed an owner workspace: set `SEED_AUTH0_SUB` and `SEED_USER_EMAIL` to an Auth0 user who has signed in at least once, then run `npm run db:seed`.
8. Start the web app: `npm run dev`.
9. In a second terminal, start the PostgreSQL-backed background worker: `npm run worker`.

Open `http://localhost:3000`. Health check: `GET /api/health` (returns degraded until the worker heartbeat is fresh).

The queue uses the same PostgreSQL database configured by `DATABASE_URL`; pg-boss creates and manages its own queue tables when the application/worker starts.

## Airbyte provider deployment modes

- `MANAGED_CLOUD`: Snowbridge provisions a dedicated Airbyte Cloud workspace using `AIRBYTE_MANAGED_CLIENT_ID`, `AIRBYTE_MANAGED_CLIENT_SECRET`, and optionally `AIRBYTE_MANAGED_ORGANIZATION_ID`. The customer does not supply Airbyte credentials.
- `CLOUD`: a workspace owner connects an existing customer-managed Airbyte Cloud workspace using that workspace's application credentials.
- `SELF_MANAGED`: a workspace owner connects an operator-allowlisted customer-hosted Airbyte deployment over HTTPS with its application credentials. Configure `AIRBYTE_SELF_HOSTED_ALLOWED_HOSTS` with exact hostnames.

Each Snowbridge workspace receives its own managed Airbyte workspace; do not configure one shared Airbyte workspace for multiple Snowbridge tenants.

## Airbyte Cloud setup

Create an Airbyte application in the Airbyte UI and obtain its client ID and client secret. In Snowbridge, an OWNER or ADMIN can register a Cloud deployment for their workspace by sending:

```http
POST /api/workspaces/{workspaceId}/provider-deployments
Content-Type: application/json
```

```json
{
  "name": "Production Airbyte",
  "mode": "CLOUD",
  "externalWorkspaceId": "YOUR_AIRBYTE_WORKSPACE_UUID",
  "clientId": "YOUR_AIRBYTE_CLIENT_ID",
  "clientSecret": "YOUR_AIRBYTE_CLIENT_SECRET"
}
```

The API encrypts credentials using AES-256-GCM before saving them. The encryption key must be a base64-encoded 32-byte value and must remain stable across restarts and backups. Do not rotate it without a credential re-encryption plan.

Test the deployment with `POST /api/workspaces/{workspaceId}/provider-deployments/{deploymentId}/test`. List connector definitions with `GET /api/workspaces/{workspaceId}/provider-deployments/{deploymentId}/connectors`.

Self-managed deployments are supported through the same provider interface. Configure `AIRBYTE_SELF_HOSTED_ALLOWED_HOSTS` as a comma-separated exact-host allowlist; only HTTPS origins are accepted (HTTP is permitted for `localhost` only when explicitly enabled). Self-managed Airbyte application client IDs and secrets are encrypted at rest. Do not allow arbitrary customer URLs: keep the allowlist operator-controlled.

## Security requirements
Resolve authenticated workspace membership at every service boundary before accessing tenant-owned data. Never trust client-provided workspace IDs. Keep Auth0, Airbyte, and Stripe credentials server-side. Store API keys only as hashes and display plaintext once at creation. Verify webhook signatures and avoid logging credentials or connector secrets.

## Implementation status
- Foundation, migrations, local seed, Auth0 and PostgreSQL-backed pg-boss: implemented; verify on your local PostgreSQL.
- Provider contract, managed Cloud workspace provisioning, customer-managed Cloud, allowlisted self-managed Airbyte: implemented; verify with Airbyte test workspaces.
- Connector catalog, schema-driven connector setup, source/destination creation, pipeline lifecycle and sync execution: implemented as an alpha workflow; verify against your Airbyte API version.
- Run polling, history, notifications, audit, usage, quotas, rate limits and admin overview: implemented as initial operational foundations.
- Stripe checkout, portal and idempotent webhook state handling: implemented; requires Stripe test credentials and configured products.
- Production security review, alert delivery, backups/restore drills, tenant-isolation penetration tests, provider API-version compatibility, and live end-to-end test evidence remain before production.

**Status:** testable alpha. Do not use for production data until the operational and security verification checklist is complete.

## Workspace operations and testing

- Manage members at `GET/POST /api/workspaces/{workspaceId}/members` and update/remove them at `/members/{userId}`. Only workspace owners can grant or change administrator roles; the last owner cannot be removed.
- Create provider resources through `POST /api/workspaces/{workspaceId}/connections` with `connectorType`, `providerDeploymentId`, `connectorDefinitionId`, and connector `configuration`. Connector secrets are sent to Airbyte and are not persisted in Snowbridge.
- Create pipelines through `POST /api/workspaces/{workspaceId}/pipelines`, trigger a run through `POST /pipelines/{pipelineId}/sync`, and read run history through `GET /pipelines/{pipelineId}/runs`.
- Workspace quotas are enforced by the API. Defaults are free (2 pipelines, 1 provider, 100 successful syncs/month), pro (25, 10, 5,000), and enterprise (effectively unlimited). Adjust `src/lib/plans.ts` and Stripe price metadata before selling plans.
- Platform administrators listed in `PLATFORM_ADMIN_AUTH0_SUBJECTS` can read `GET /api/admin/overview`.
- Health check verifies PostgreSQL; monitor the worker process separately with your process supervisor.

Run `npm run typecheck`, `npm run lint`, and `npm test` before review. CI runs Prisma migrations against a disposable PostgreSQL service.

### Rotate Airbyte credential encryption keys

1. Add both old and new base64 32-byte keys to `AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS`, keyed by numeric version (for example `{"1":"OLD_BASE64","2":"NEW_BASE64"}`).
2. Set `AIRBYTE_CREDENTIALS_ACTIVE_KEY_VERSION=2` and deploy the new environment.
3. Run `npm run db:rotate-airbyte-credentials` once against the production database.
4. Verify all provider deployments use version 2 before removing version 1 from the keyring. Keep the old key available until database backups encrypted with it have expired.

The legacy single-key variable remains supported as version 1 for existing installations.

## Backup and restore

Create a PostgreSQL backup before applying migrations:

```bash
pg_dump --format=custom --no-owner --file=snowbridge-$(date +%F).dump "$DATABASE_URL"
```

Restore into an empty database with:

```bash
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" snowbridge-YYYY-MM-DD.dump
```

Back up `AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS` separately from the database. A database backup without the matching encryption key versions cannot recover provider credentials. Test restore procedures regularly and keep secrets in a dedicated secret manager in production.

## Backup and restore

Create a PostgreSQL backup before applying migrations:

```bash
pg_dump --format=custom --no-owner --file=snowbridge-$(date +%F).dump "$DATABASE_URL"
```

Restore into an empty database with:

```bash
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" snowbridge-YYYY-MM-DD.dump
```

Back up `AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS` separately from the database. A database backup without the matching encryption key versions cannot recover provider credentials. Test restore procedures regularly and keep secrets in a dedicated secret manager in production.
