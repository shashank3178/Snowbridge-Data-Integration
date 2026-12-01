import PgBoss from "pg-boss";

type PipelineJob = { pipelineId: string; workspaceId: string };

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the PostgreSQL job worker");

  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL });
  boss.on("error", error => console.error("PostgreSQL job queue error", error));

  await boss.start();
  await boss.createQueue("pipeline-runs");
  await boss.work<PipelineJob>("pipeline-runs", async jobs => {
    for (const job of jobs) {
      const { pipelineId, workspaceId } = job.data;
      if (!pipelineId || !workspaceId) throw new Error("INVALID_PIPELINE_JOB");
      console.info("Accepted pipeline execution", { pipelineId, workspaceId, jobId: job.id });
      // TODO: load the tenant-owned pipeline, create a run record, and invoke its provider.
    }
  });

  console.info("Snowbridge PostgreSQL-backed worker started");
  const shutdown = async () => {
    await boss.stop({ graceful: true, timeout: 10_000 });
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch(error => {
  console.error("Failed to start Snowbridge worker", error);
  process.exit(1);
});
