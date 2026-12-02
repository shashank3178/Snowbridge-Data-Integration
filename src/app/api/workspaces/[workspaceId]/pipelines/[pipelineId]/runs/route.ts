import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership } from "@/lib/tenant";

type Context = { params: Promise<{ workspaceId: string; pipelineId: string }> };
const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), before: z.string().datetime().optional() });
export async function GET(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, pipelineId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_QUERY" }, { status: 400 });
  const pipeline = await db.pipeline.findFirst({ where: { id: pipelineId, workspaceId }, select: { id: true } });
  if (!pipeline) return NextResponse.json({ error: "PIPELINE_NOT_FOUND" }, { status: 404 });
  const runs = await db.pipelineRun.findMany({
    where: { pipelineId, ...(parsed.data.before ? { createdAt: { lt: new Date(parsed.data.before) } } : {}) },
    orderBy: { createdAt: "desc" }, take: parsed.data.limit,
    select: { id: true, status: true, startedAt: true, finishedAt: true, recordsRead: true, recordsWritten: true, error: true, providerJobStatus: true, createdAt: true },
  });
  return NextResponse.json({ runs: runs.map(run => ({ ...run, recordsRead: run.recordsRead.toString(), recordsWritten: run.recordsWritten.toString() })) });
}
