# Architecture decisions

## Modular monolith
The Next.js application owns the user-facing control plane and server-side domain services. BullMQ runs as a separate process from the same codebase. Domain modules communicate through TypeScript interfaces rather than provider-specific calls.

## Local infrastructure
Development uses a PostgreSQL server installed and managed on the developer's machine, configured through `DATABASE_URL`. Redis is also expected as a local service for BullMQ. Neither database nor queue service is provisioned by this repository; no Docker runtime is required.

## Tenant boundary
A workspace is the tenant boundary. User-to-workspace access is represented by Membership. Resolve the authenticated user and membership before every tenant-scoped read or write. A client-supplied workspace id is a selector, never proof of authorization.

## Integration provider boundary
`DataIntegrationProvider` isolates orchestration from Airbyte-specific HTTP details. Credentials are server-side environment secrets. Add providers by implementing the same interface.

## Background processing
API handlers enqueue durable pipeline jobs. Workers validate input, load pipeline and workspace ownership from the database, execute provider operations, and persist run lifecycle transitions. Retry only idempotent operations.

## Production hardening still required
Add authenticated service guards, rate limits, encrypted connector secrets, API-key authentication/rotation, redacted logs, database migrations, tenant-isolation tests, backup/restore, and deployment health checks before production use.
