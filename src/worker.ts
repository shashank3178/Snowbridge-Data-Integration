import PgBoss from "pg-boss";
import { PrismaClient } from "@prisma/client";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { enqueuePipelineRunPoll } from "@/lib/queue";
import { recordUsage } from "@/lib/usage";

type PipelineJob = { pipelineId: string; workspaceId: string; runId: string };
type PollJob = { workspaceId: string; runId: string };
const prisma = new PrismaClient();

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the PostgreSQL job worker");
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL });
  boss.on("error", error => console.error("PostgreSQL job queue error", error));
  await boss.start();
  await boss.createQueue("pipeline-runs");
  await boss.createQueue("pipeline-run-polls");

  await boss.work<PipelineJob>("pipeline-runs", async jobs => {
    for (const job of jobs) {
      const { pipelineId, workspaceId, runId } = job.data;
      const run = await prisma.pipelineRun.findFirst({ where: { id: runId, pipelineId, pipeline: { workspaceId } } });
      if (!run || run.status !== "QUEUED") continue;
      try {
        const pipeline = await prisma.pipeline.findFirst({
          where: { id: pipelineId, workspaceId, status: "ACTIVE" },
          include: { sourceConnection: true, destinationConnection: true },
        });
        if (!pipeline?.externalId || !pipeline.providerDeploymentId) throw new Error("PIPELINE_PROVIDER_CONFIGURATION_MISSING");
        const provider = await getWorkspaceAirbyteProvider(workspaceId, pipeline.providerDeploymentId);
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "RUNNING", startedAt: new Date() } });
        const remoteJob = await provider.triggerSync(pipeline.externalId);
        await prisma.pipelineRun.update({
          where: { id: runId },
          data: { providerJobId: remoteJob.id, providerJobStatus: remoteJob.status, metadata: { provider: "airbyte", jobType: remoteJob.jobType ?? "sync" } },
        });
        await enqueuePipelineRunPoll(workspaceId, runId);
      } catch (error) {
        const message = error instanceof Error ? error.message : "PIPELINE_EXECUTION_FAILED";
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: message.slice(0, 500) } });
        await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_FAILED", title: "Pipeline run failed", message: "A pipeline could not be started. Review its run details for more information.", metadata: { pipelineId, runId } } }).catch(() => undefined);
      }
    }
  });

  await boss.work<PollJob>("pipeline-run-polls", async jobs => {
    for (const job of jobs) {
      const { workspaceId, runId } = job.data;
      const run = await prisma.pipelineRun.findFirst({ where: { id: runId, pipeline: { workspaceId } }, include: { pipeline: true } });
      if (!run || !run.providerJobId || ["SUCCEEDED", "FAILED", "CANCELLED"].includes(run.status)) continue;
      if (!run.pipeline.providerDeploymentId) throw new Error("PIPELINE_PROVIDER_CONFIGURATION_MISSING");
      if (Date.now() - run.createdAt.getTime() > 24 * 60 * 60 * 1000) {
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: "AIRBYTE_JOB_POLL_TIMEOUT" } });
        return;
      }
      const provider = await getWorkspaceAirbyteProvider(workspaceId, run.pipeline.providerDeploymentId);
      const remote = await provider.getJob(run.providerJobId);
      const now = new Date();
      if (remote.status === "succeeded") {
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: "SUCCEEDED", providerJobStatus: remote.status, finishedAt: now, lastPolledAt: now, recordsRead: BigInt(remote.recordsRead ?? 0), recordsWritten: BigInt(remote.recordsWritten ?? 0), logs: { providerJobId: remote.id, providerStatus: remote.status, polledAt: now.toISOString() } } });
        await recordUsage({ workspaceId, metric: "successful_sync_runs", quantity: 1n, periodStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), idempotencyKey: `pipeline-run:${runId}:success` });
        await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_SUCCEEDED", title: "Pipeline run completed", message: `Pipeline "${run.pipeline.name}" completed successfully.`, metadata: { pipelineId: run.pipelineId, runId } } });
      } else if (remote.status === "failed" || remote.status === "cancelled") {
        await prisma.pipelineRun.update({ where: { id: runId }, data: { status: remote.status === "failed" ? "FAILED" : "CANCELLED", providerJobStatus: remote.status, finishedAt: now, lastPolledAt: now, error: "AIRBYTE_JOB_FAILED", logs: { providerJobId: remote.id, providerStatus: remote.status, polledAt: now.toISOString() } } });
        await prisma.notification.create({ data: { workspaceId, type: "PIPELINE_FAILED", title: "Pipeline run failed", message: `Pipeline "${run.pipeline.name}" did not complete successfully.`, metadata: { pipelineId: run.pipelineId, runId } } });
      } else {
        await prisma.pipelineRun.update({ where: { id: runId }, data: { providerJobStatus: remote.status, lastPolledAt: now, logs: { providerJobId: remote.id, providerStatus: remote.status, polledAt: now.toISOString() } } });
        await enqueuePipelineRunPoll(workspaceId, runId);
      }
    }
  });

  console.info("Snowbridge PostgreSQL-backed worker started");
  const shutdown = async () => {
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
