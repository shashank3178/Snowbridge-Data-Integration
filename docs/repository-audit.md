# Repository audit — 2026-12-02

Audited ref: `feat/snowbridge-foundation` at `879d43b3a3cb7ebf762d0cecc453f6751f368a81`.
Pull request: #1, open and draft, targeting `main`.

## Existing foundation

- Next.js App Router, React, TypeScript, Tailwind, Prisma, PostgreSQL.
- Workspace membership and role helpers; tenant-scoped connection and pipeline routes.
- Auth0 user resolution and middleware foundation.
- pg-boss queue and worker process.
- Initial Airbyte adapter and Stripe foundations.

## Findings and gaps

1. The Airbyte adapter uses older/non-current API endpoint shapes for connector definitions and has no per-deployment workspace context.
2. Its `testConnection` method returns success for any non-empty input and does not call Airbyte.
3. Provider credentials are environment-only; there is no workspace-owned deployment record or encrypted credential storage.
4. The worker currently acknowledges pipeline jobs but does not create run records or invoke Airbyte.
5. Prisma schema has no provider deployment model; there are no committed Prisma migrations in the repository tree.
6. The existing tests are a small initial suite and do not exercise Airbyte API behavior, credential handling, or provider isolation.

## First implementation scope

- Add workspace-scoped Airbyte deployment metadata for Cloud and future self-managed mode.
- Encrypt client credentials with AES-256-GCM using a separately configured 32-byte key.
- Implement real Airbyte Cloud token acquisition and workspace connectivity verification.
- Add tenant-protected deployment create/list/test endpoints.
- Keep self-managed mode represented in the schema, but do not enable arbitrary self-managed URLs until outbound URL/SSRF controls are implemented.
- Keep connector discovery and connection creation as follow-on increments.

## Validation status

This audit was performed against repository contents and GitHub metadata. No local install, Prisma migration, lint, typecheck, or test command was run in this environment. CI is configured to run those checks on the pull request.
