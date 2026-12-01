# Architecture decisions

## Modular monolith
The Next.js application owns the user-facing control plane and server-side domain services. A separate Node.js worker process from the same codebase consumes background jobs. Domain modules communicate through TypeScript interfaces rather than provider-specific calls.

## Local infrastructure
Development requires only a locally installed PostgreSQL server, configured through `DATABASE_URL`. No Docker runtime, Redis server, or separate queue service is required. The durable job queue is implemented with pg-boss and stored in the same PostgreSQL instance as application data (in pg-boss-managed tables).

## Tenant boundary
A workspace is the tenant boundary. User-to-workspace access is represented by Membership. Resolve the authenticated user and membership before every tenant-scoped read or write. A client-supplied workspace id is a selector, never proof of authorization.

## Integration provider boundary
`DataIntegrationProvider` isolates orchestration from Airbyte-specific HTTP details. Credentials are server-side environment secrets. Add providers by implementing the same interface.

## Background processing
API handlers enqueue durable pipeline jobs through pg-boss. pg-boss uses PostgreSQL for job persistence, scheduling, locking, and retries; it does not require Redis. Workers validate job input, load pipeline and workspace ownership from the database, execute provider operations, and persist run lifecycle transitions. Retry only idempotent operations.

## Production hardening still required
Add authenticated service guards, rate limits, encrypted connector secrets, API-key authentication/rotation, redacted logs, database migrations, tenant-isolation tests, backup/restore, and deployment health checks before production use.
