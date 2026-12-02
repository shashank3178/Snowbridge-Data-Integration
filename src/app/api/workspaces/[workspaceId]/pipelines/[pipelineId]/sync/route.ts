import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { enqueuePipelineRun } from "@/lib/queue";
import { writeAuditEvent } from "@/lib/audit";
import { checkWorkspaceQuota } from "@/lib/plans";
import { consumeRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ workspaceId: string; pipelineId: string }> };
export async function POST(_request: Request, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, pipelineId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const rate = await consumeRateLimit(`pipeline-sync:${user.id}`, 30, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "RATE_LIMITED", retryAfterSeconds: rate.retryAfterSeconds }, { status: 429 });
  const quota = await checkWorkspaceQuota(workspaceId, "monthly_sync_runs");
  if (!quota.allowed) return NextResponse.json({ error: "PLAN_QUOTA_EXCEEDED", quota }, { status: 402 });
  const pipeline = await db.pipeline.findFirst({ where: { id: pipelineId, workspaceId, status: "ACTIVE" }, select: { id: true, name: true } });
  if (!pipeline) return NextResponse.json({ error: "ACTIVE_PIPELINE_NOT_FOUND" }, { status: 404 });
  const run = await db.pipelineRun.create({ data: { pipelineId, status: "QUEUED" }, select: { id: true, status: true, createdAt: true } });
  try {
    const job = await enqueuePipelineRun(pipelineId, workspaceId, run.id);
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "pipeline.sync_requested", resourceType: "pipeline", resourceId: pipelineId, metadata: { runId: run.id } }).catch(() => undefined);
    return NextResponse.json({ run, queueJobId: job.id }, { status: 202 });
  } catch {
    await db.pipelineRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), error: "QUEUE_UNAVAILABLE" } });
    return NextResponse.json({ error: "QUEUE_UNAVAILABLE", runId: run.id }, { status: 503 });
  }
}
