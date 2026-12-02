import PgBoss from "pg-boss";

type PipelineJob = { pipelineId: string; workspaceId: string; runId: string; attempt?: number };
type PollJob = { workspaceId: string; runId: string; attempt?: number; pollCount?: number };

const globalForQueue = globalThis as typeof globalThis & {
  snowbridgeQueue?: PgBoss;
  snowbridgeQueueReady?: Promise<PgBoss>;
};

async function getQueue(): Promise<PgBoss> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the PostgreSQL job queue");
  if (!globalForQueue.snowbridgeQueueReady) {
    const boss = globalForQueue.snowbridgeQueue ?? new PgBoss({ connectionString: process.env.DATABASE_URL });
    globalForQueue.snowbridgeQueue = boss;
    globalForQueue.snowbridgeQueueReady = (async () => {
      await boss.start();
      await boss.createQueue("pipeline-runs");
      await boss.createQueue("pipeline-run-polls");
      return boss;
    })();
  }
  return globalForQueue.snowbridgeQueueReady;
}

export async function enqueuePipelineRun(pipelineId: string, workspaceId: string, runId: string) {
  const boss = await getQueue();
  const id = await boss.send("pipeline-runs", { pipelineId, workspaceId, runId, attempt: 0 } satisfies PipelineJob, {
    retryLimit: 0, singletonKey: runId,
  });
  if (!id) throw new Error("PIPELINE_JOB_ENQUEUE_FAILED");
  return { id };
}

export async function enqueuePipelineRunPoll(workspaceId: string, runId: string, delayMs = 20_000, attempt = 0, pollCount = 0) {
  const boss = await getQueue();
  const id = await boss.send("pipeline-run-polls", { workspaceId, runId, attempt, pollCount } satisfies PollJob, {
    startAfter: new Date(Date.now() + delayMs), retryLimit: 0, singletonKey: `${runId}:${attempt}:${pollCount}`,
  });
  if (!id) throw new Error("PIPELINE_POLL_ENQUEUE_FAILED");
  return { id };
}
