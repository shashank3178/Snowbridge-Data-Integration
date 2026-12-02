import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string; pipelineId: string }> };
const schema = z.object({ action: z.enum(["pause", "resume", "delete"]) });
export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, pipelineId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  const pipeline = await db.pipeline.findFirst({ where: { id: pipelineId, workspaceId }, select: { id: true, externalId: true, providerDeploymentId: true } });
  if (!pipeline || !pipeline.externalId || !pipeline.providerDeploymentId) return NextResponse.json({ error: "PIPELINE_NOT_FOUND" }, { status: 404 });
  try {
    const provider = await getWorkspaceAirbyteProvider(workspaceId, pipeline.providerDeploymentId);
    if (parsed.data.action === "delete") {
      await provider.deleteConnection(pipeline.externalId);
      await db.pipeline.updateMany({ where: { id: pipelineId, workspaceId }, data: { status: "DELETED" } });
    } else {
      await provider.updateConnection(pipeline.externalId, { status: parsed.data.action === "pause" ? "inactive" : "active" });
      await db.pipeline.updateMany({ where: { id: pipelineId, workspaceId }, data: { status: parsed.data.action === "pause" ? "PAUSED" : "ACTIVE" } });
    }
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: `pipeline.${parsed.data.action}d`, resourceType: "pipeline", resourceId: pipelineId });
    return NextResponse.json({ success: true, status: parsed.data.action === "pause" ? "PAUSED" : parsed.data.action === "resume" ? "ACTIVE" : "DELETED" });
  } catch {
    return NextResponse.json({ error: "PIPELINE_UPDATE_FAILED" }, { status: 502 });
  }
}
