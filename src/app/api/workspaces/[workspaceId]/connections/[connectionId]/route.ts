import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string; connectionId: string }> };
export async function DELETE(_request: Request, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, connectionId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const connection = await db.connection.findFirst({ where: { id: connectionId, workspaceId }, select: { id: true, connectorType: true, externalId: true, providerDeploymentId: true } });
  if (!connection) return NextResponse.json({ error: "CONNECTION_NOT_FOUND" }, { status: 404 });
  const references = await db.pipeline.count({ where: { workspaceId, OR: [{ sourceConnectionId: connectionId }, { destinationConnectionId: connectionId }] } });
  if (references > 0) return NextResponse.json({ error: "CONNECTION_REFERENCED_BY_PIPELINES" }, { status: 409 });
  try {
    if (connection.externalId && connection.providerDeploymentId) {
      const provider = await getWorkspaceAirbyteProvider(workspaceId, connection.providerDeploymentId);
      await provider.deleteResource(connection.connectorType === "SOURCE" ? "source" : "destination", connection.externalId);
    }
    await db.connection.deleteMany({ where: { id: connectionId, workspaceId } });
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "connection.deleted", resourceType: "connection", resourceId: connectionId });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "CONNECTION_DELETE_FAILED" }, { status: 502 });
  }
}
