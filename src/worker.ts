import PgBoss from "pg-boss";
import { PrismaClient } from "@prisma/client";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { enqueuePipelineRunPoll } from "@/lib/queue";
import { recordUsage } from "@/lib/usage";

type PipelineJob = { pipelineId: string; workspaceId: string; runId: string; attempt?: number };
type PollJob = { workspaceId: string; runId: string; attempt?: number; pollCount?: number };
const prisma = new PrismaClient();
const MAX_TRIGGER_ATTEMPTS = 3;
const MAX_POLL_ATTEMPTS = 8;
const retryDelay = (attempt: number) => Math.min(90_000, 5_000 * 2 ** attempt);

async function reconcilePipelines() {
  const deployments = await prisma.providerDeployment.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, workspaceId: true },
  });
  for (const deployment of deployments) {
    try {
      const provider = await getWorkspaceAirbyteProvider(deployment.workspaceId, deployment.id);
      const remoteConnections = await provider.listConnections();
      const byId = new Map(remoteConnections.map(connection => [connection.id, connection]));
      const pipelines = await prisma.pipeline.findMany({
        where: { workspaceId: deployment.workspaceId, providerDeploymentId: deployment.id, status: { not: "DELETED" } },
        select: { id: true, name: true, externalId: true, status: true },
      });
      for (const pipeline of pipelines) {
        const remote = pipeline.externalId ? byId.get(pipeline.externalId) : undefined;
        const nextStatus = !remote ? "DRAFT"
          : remote.status === "active" ? "ACTIVE"
          : remote.status === "inactive" ? "PAUSED"
          : remote.status === "deprecated" ? "DRAFT"
          : pipeline.status;
        if (nextStatus !== pipeline.status) {
          await prisma.pipeline.updateMany({ where: { id: pipeline.id, workspaceId: deployment.workspaceId }, data: { status: nextStatus } });
          await prisma.notification.create({
            data: {
              workspaceId: deployment.workspaceId,
              type: "PIPELINE_RECONCILED",
              title: "Pipeline state synchronized",
              message: remote ? `Pipeline "${pipeline.name}" was updated to match its Airbyte connection state.` : `Pipeline "${pipeline.name}" no longer exists in Airbyte and was moved to draft.`,
              metadata: { pipelineId: pipeline.id, providerStatus: remote?.status ?? "missing" },
            },
          }).catch(() => undefined);
        }
      }
    } catch {
      // A provider outage must not stop reconciliation for other workspaces or the worker.
    }
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the PostgreSQL job worker");
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL });
  boss.on("error", error => console.error("PostgreSQL job queue error", error));
  await boss.start();
  await boss.createQueue("pipeline-runs");
  await boss.createQueue("pipeline-run-polls");

  const heartbeat = async () => prisma.workerHeartbeat.upsert({
    where: { name: "pipeline-worker" },
    create: { name: "pipeline-worker", lastSeenAt: new Date(), metadata: { queues: ["pipeline-runs", "pipeline-run-polls"] } },
    update: { lastSeenAt: new Date() },
  });
  await heartbeat();
  const heartbeatTimer = setInterval(() => { heartbeat().catch(error => console.error("Worker heartbeat update failed", error)); }, 30_000);
  heartbeatTimer.unref();
  const reconcileTimer = setInterval(() => { reconcilePipelines().catch(() => undefined); }, 5 * 60_000);
  reconcileTimer.unref();

  await boss.work<PipelineJob>("pipeline-runs", async jobs => {
    for (const job of jobs) {
      const { pipelineId, workspaceId, runId } = job.data;
      const attempt = job.data.attempt ?? 0;
      const run = await prisma.pipelineRun.findFirst({ where: { id: runId, pipelineId, pipeline: { workspaceId } } });
      if (!run || run.providerJobId || ["SUCCEEDED", "FAILED", "CANCELLED", "RUNNING"].includes(run.status)) continue;
      try {
        const pipeline = await prisma.pipeline.findFirst({ where: { id: pipelineId, workspaceId, status: "ACTIVE" } });
        if (!pipeline?.externalId || !pipeline.providerDeploymentId) throw new Error("PIPELINE_PROVIDER_CONFIGURATION_MISSING");
        const provider = await getWorkspaceAirbyteProvider(workspaceId, pipeline.providerDeploymentId);
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "RUNNING", startedAt: run.startedAt ?? new Date(), error: null } });
        const remoteJob = await provider.triggerSync(pipeline.externalId);
        await prisma.pipelineRun.update({
          where: { id: runId },
          data: { providerJobId: remoteJob.id, providerJobStatus: remoteJob.status, metadata: { provider: "airbyte", jobType: remoteJob.jobType ?? "sync" } },
        });
      } catch {
        const latest = await prisma.pipelineRun.findUnique({ where: { id: runId }, select: { status: true, providerJobId: true } });
        if (latest?.providerJobId) {
          await enqueuePipelineRunPoll(workspaceId, runId).catch(() => undefined);
          continue;
        }
        if (latest?.status === "RUNNING") {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { error: "PROVIDER_TRIGGER_REQUIRES_RECONCILIATION" } });
          await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_RECONCILIATION_REQUIRED", title: "Pipeline needs review", message: "Snowbridge could not confirm whether Airbyte accepted this sync request. Check Airbyte before retrying to avoid duplicate work.", metadata: { pipelineId, runId } } }).catch(() => undefined);
          continue;
        }
        if (attempt < MAX_TRIGGER_ATTEMPTS) {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "QUEUED", error: "PROVIDER_TRIGGER_RETRY_SCHEDULED" } });
          await boss.send("pipeline-runs", { pipelineId, workspaceId, runId, attempt: attempt + 1 }, {
            startAfter: new Date(Date.now() + retryDelay(attempt)), retryLimit: 0, singletonKey: `${runId}:retry:${attempt + 1}`,
          });
        } else {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: "PROVIDER_TRIGGER_FAILED" } });
          await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_FAILED", title: "Pipeline run failed", message: "Snowbridge could not start the Airbyte sync after several attempts.", metadata: { pipelineId, runId } } }).catch(() => undefined);
        }
        continue;
      }
      await enqueuePipelineRunPoll(workspaceId, runId).catch(async () => {
        await boss.send("pipeline-run-polls", { workspaceId, runId, attempt: 0, pollCount: 0 }, {
          startAfter: new Date(Date.now() + 20_000), retryLimit: 0, singletonKey: `${runId}:poll:recovery`,
        });
      });
    }
  });

  await boss.work<PollJob>("pipeline-run-polls", async jobs => {
    for (const job of jobs) {
      const { workspaceId, runId } = job.data;
      const attempt = job.data.attempt ?? 0;
      const pollCount = job.data.pollCount ?? 0;
      const run = await prisma.pipelineRun.findFirst({ where: { id: runId, pipeline: { workspaceId } }, include: { pipeline: true } });
      if (!run || !run.providerJobId || ["SUCCEEDED", "FAILED", "CANCELLED"].includes(run.status)) continue;
      if (Date.now() - run.createdAt.getTime() > 24 * 60 * 60 * 1000) {
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: "AIRBYTE_JOB_POLL_TIMEOUT" } });
        return;
      }
      try {
        if (!run.pipeline.providerDeploymentId) throw new Error("PIPELINE_PROVIDER_CONFIGURATION_MISSING");
        const provider = await getWorkspaceAirbyteProvider(workspaceId, run.pipeline.providerDeploymentId);
        const remote = await provider.getJob(run.providerJobId);
        const now = new Date();
        const safeLogs = { providerJobId: remote.id, providerStatus: remote.status, polledAt: now.toISOString() };
        if (remote.status === "succeeded") {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "SUCCEEDED", providerJobStatus: remote.status, finishedAt: now, lastPolledAt: now, recordsRead: BigInt(remote.recordsRead ?? 0), recordsWritten: BigInt(remote.recordsWritten ?? 0), logs: safeLogs } });
          await recordUsage({ workspaceId, metric: "successful_sync_runs", quantity: 1n, periodStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), idempotencyKey: `pipeline-run:${runId}:success` });
          await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_SUCCEEDED", title: "Pipeline run completed", message: `Pipeline "${run.pipeline.name}" completed successfully.`, metadata: { pipelineId: run.pipelineId, runId } } });
        } else if (remote.status === "failed" || remote.status === "cancelled") {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { status: remote.status === "failed" ? "FAILED" : "CANCELLED", providerJobStatus: remote.status, finishedAt: now, lastPolledAt: now, error: "AIRBYTE_JOB_FAILED", logs: safeLogs } });
          await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_FAILED", title: "Pipeline run failed", message: `Pipeline "${run.pipeline.name}" did not complete successfully.`, metadata: { pipelineId: run.pipelineId, runId } } });
        } else {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { providerJobStatus: remote.status, lastPolledAt: now, logs: safeLogs } });
          await enqueuePipelineRunPoll(workspaceId, runId, 20_000, 0, pollCount + 1);
        }
      } catch {
        if (attempt < MAX_POLL_ATTEMPTS) {
          await enqueuePipelineRunPoll(workspaceId, runId, retryDelay(attempt), attempt + 1, pollCount);
        } else {
          await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: "AIRBYTE_JOB_POLL_FAILED" } });
        }
      }
    }
  });

  console.info("Snowbridge PostgreSQL-backed worker started");
  const shutdown = async () => {
    clearInterval(heartbeatTimer);
    clearInterval(reconcileTimer);
    await boss.stop({ graceful: true, timeout: 10_000 });
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch(async error => {
  console.error("Failed to start Snowbridge worker", error);
  await prisma.$disconnect();
  process.exit(1);
});
