import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string; pipelineId: string }> };
const actionSchema = z.object({ action: z.enum(["pause", "resume", "delete"]) });
const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  schedule: z.string().max(120).nullable().optional(),
  configurations: z.record(z.string(), z.unknown()).optional(),
}).refine(value => Object.keys(value).length > 0, "At least one pipeline field must be supplied");
const schema = z.union([actionSchema, updateSchema]);

export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, pipelineId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  const pipeline = await db.pipeline.findFirst({ where: { id: pipelineId, workspaceId }, select: { id: true, externalId: true, providerDeploymentId: true } });
  if (!pipeline || !pipeline.externalId || !pipeline.providerDeploymentId) return NextResponse.json({ error: "PIPELINE_NOT_FOUND" }, { status: 404 });
  try {
    const provider = await getWorkspaceAirbyteProvider(workspaceId, pipeline.providerDeploymentId);
    if ("action" in parsed.data) {
      if (parsed.data.action === "delete") {
        await provider.deleteConnection(pipeline.externalId);
        await db.pipeline.updateMany({ where: { id: pipelineId, workspaceId }, data: { status: "DELETED" } });
      } else {
        await provider.updateConnection(pipeline.externalId, { status: parsed.data.action === "pause" ? "inactive" : "active" });
        await db.pipeline.updateMany({ where: { id: pipelineId, workspaceId }, data: { status: parsed.data.action === "pause" ? "PAUSED" : "ACTIVE" } });
      }
      await writeAuditEvent({ workspaceId, actorUserId: user.id, action: `pipeline.${parsed.data.action}d`, resourceType: "pipeline", resourceId: pipelineId }).catch(() => undefined);
      return NextResponse.json({ success: true, status: parsed.data.action === "pause" ? "PAUSED" : parsed.data.action === "resume" ? "ACTIVE" : "DELETED" });
    }

    const input = parsed.data;
    const providerUpdate: { name?: string; schedule?: Record<string, unknown>; configurations?: Record<string, unknown> } = {};
    if (input.name !== undefined) providerUpdate.name = input.name;
    if (input.schedule !== undefined) providerUpdate.schedule = input.schedule
      ? { scheduleType: "cron", cronExpression: input.schedule }
      : { scheduleType: "manual" };
    if (input.configurations !== undefined) providerUpdate.configurations = input.configurations;
    if (Object.keys(providerUpdate).length > 0) await provider.updateConnection(pipeline.externalId, providerUpdate);
    await db.pipeline.updateMany({
      where: { id: pipelineId, workspaceId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.schedule !== undefined ? { schedule: input.schedule } : {}),
      },
    });
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "pipeline.updated", resourceType: "pipeline", resourceId: pipelineId }).catch(() => undefined);
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "PIPELINE_UPDATE_FAILED" }, { status: 502 });
  }
}
