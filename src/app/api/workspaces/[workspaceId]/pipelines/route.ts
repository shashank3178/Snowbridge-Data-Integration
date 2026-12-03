import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";
import { checkWorkspaceQuota } from "@/lib/plans";
import { consumeRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ workspaceId: string }> };
const schema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional(),
  providerDeploymentId: z.string().min(1),
  sourceConnectionId: z.string().min(1),
  destinationConnectionId: z.string().min(1),
  schedule: z.string().max(120).optional(),
  configurations: z.record(z.string(), z.unknown()).optional(),
});

export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const pipelines = await db.pipeline.findMany({
    where: { workspaceId, status: { not: "DELETED" } },
    include: { sourceConnection: { select: { id: true, name: true, connectorType: true } }, destinationConnection: { select: { id: true, name: true, connectorType: true } }, _count: { select: { runs: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ pipelines });
}

export async function POST(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  const quota = await checkWorkspaceQuota(workspaceId, "pipelines");
  if (!quota.allowed) return NextResponse.json({ error: "PLAN_QUOTA_EXCEEDED", quota }, { status: 402 });
  const rate = await consumeRateLimit(`pipelines:create:${user.id}`, 10, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "RATE_LIMITED", retryAfterSeconds: rate.retryAfterSeconds }, { status: 429 });
  const input = parsed.data;
  if (input.sourceConnectionId === input.destinationConnectionId) return NextResponse.json({ error: "SOURCE_AND_DESTINATION_MUST_DIFFER" }, { status: 400 });
  const connections = await db.connection.findMany({
    where: { workspaceId, id: { in: [input.sourceConnectionId, input.destinationConnectionId] }, providerDeploymentId: input.providerDeploymentId, status: "ACTIVE" },
    select: { id: true, connectorType: true, externalId: true },
  });
  const source = connections.find(c => c.id === input.sourceConnectionId);
  const destination = connections.find(c => c.id === input.destinationConnectionId);
  if (connections.length !== 2 || source?.connectorType !== "SOURCE" || destination?.connectorType !== "DESTINATION" || !source.externalId || !destination.externalId) {
    return NextResponse.json({ error: "ACTIVE_SOURCE_AND_DESTINATION_REQUIRED" }, { status: 400 });
  }
  try {
    const provider = await getWorkspaceAirbyteProvider(workspaceId, input.providerDeploymentId);
    const remote = await provider.createConnection({
      name: input.name, sourceId: source.externalId, destinationId: destination.externalId,
      schedule: input.schedule ? { scheduleType: "cron", cronExpression: input.schedule } : { scheduleType: "manual" },
      configurations: input.configurations,
    });
    try {
      const pipeline = await db.pipeline.create({
        data: { workspaceId, name: input.name, description: input.description, providerDeploymentId: input.providerDeploymentId, externalId: remote.id, sourceConnectionId: source.id, destinationConnectionId: destination.id, schedule: input.schedule, status: "ACTIVE" },
        select: { id: true, name: true, status: true, externalId: true, createdAt: true },
      });
      await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "pipeline.created", resourceType: "pipeline", resourceId: pipeline.id }).catch(() => undefined);
      return NextResponse.json({ pipeline }, { status: 201 });
    } catch (error) {
      await provider.deleteConnection(remote.id).catch(() => undefined);
      throw error;
    }
  } catch {
    return NextResponse.json({ error: "PIPELINE_CREATE_FAILED" }, { status: 502 });
  }
}
