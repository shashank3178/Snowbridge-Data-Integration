# Operations runbook

## Local process model

- Web: `npm run dev` (Next.js)
- Worker: `npm run worker` (pg-boss consumers)
- Database: local PostgreSQL; both application data and pg-boss queues use `DATABASE_URL`
- Airbyte: managed Cloud, customer Cloud, or allowlisted self-managed deployment

No Redis or Docker is required for local Snowbridge development.

## Health and monitoring

- `GET /api/health` checks PostgreSQL and the worker heartbeat. A missing/stale heartbeat returns HTTP 503.
- The worker updates `WorkerHeartbeat` every 30 seconds. Monitor the worker process with a supervisor (systemd, PM2, container orchestrator) and alert on non-zero exit or stale heartbeat.
- Pipeline failures and completions create workspace notifications. Provider secrets and raw Airbyte job payloads are not written to run logs.
- Review `AuditLog` for workspace membership, provider, API-key, pipeline and sync actions.

## Recovery

1. Check PostgreSQL availability and `/api/health`.
2. Confirm the worker process is running and the heartbeat is recent.
3. Inspect pg-boss queue state in its schema and review `PipelineRun` status/error fields.
4. A stuck run can be retried by requesting a new sync from the pipeline screen/API after confirming the previous Airbyte job state.
5. Do not manually edit pg-boss tables unless following a tested recovery procedure.

## Backups

Use `pg_dump --format=custom` before schema changes and maintain tested `pg_restore` procedures. Back up encryption key material separately from PostgreSQL. Retain old key versions until backups encrypted with them have expired.

## Airbyte provider security

- Managed Cloud creates one Airbyte workspace per Snowbridge workspace.
- Customer-managed Cloud and self-managed credentials are encrypted with AES-256-GCM.
- Self-managed hostnames must be exact matches in `AIRBYTE_SELF_HOSTED_ALLOWED_HOSTS`; do not permit arbitrary customer URLs. Enforce outbound egress policy and DNS/IP restrictions at the network boundary.
- Rotate provider application credentials using `PATCH /api/workspaces/{workspaceId}/provider-deployments/{deploymentId}`.
- Rotate encryption keys using the versioned keyring and `npm run db:rotate-airbyte-credentials`.

## External services

Live Auth0, Airbyte, and Stripe tests require test credentials. Use dedicated test workspaces and Stripe test mode. Never paste production secrets into CI logs or issue reports.
