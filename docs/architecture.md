# Architecture decisions

## Modular monolith
The Next.js application owns the user-facing control plane and server-side domain services. The BullMQ worker is a separate process from the same codebase. Domain modules communicate through TypeScript interfaces rather than direct provider-specific calls.

## Tenant boundary
A workspace is the tenant boundary. User-to-workspace access is represented by Membership. Resolve the authenticated user and membership before every tenant-scoped read or write. Repository/service methods should require a workspace id and constrain every query by it. A client-supplied workspace id is a selector, never proof of authorization.

## Integration provider boundary
`DataIntegrationProvider` isolates the orchestration domain from Airbyte-specific HTTP details. Credentials are server-side environment secrets. Add additional providers by implementing the same interface.

## Background processing
API handlers enqueue durable pipeline jobs. Workers validate job input, load pipeline and workspace ownership from the database, and execute provider operations. Retry only idempotent operations and persist run lifecycle transitions.

## Production hardening still required
Add authenticated route guards and user provisioning, audit events, rate limits, encrypted connector secrets, signed Stripe webhooks, API-key hashing/rotation, structured redacted logs, database migrations, tenant-isolation tests, backup/restore procedures, and deployment health checks before production use.