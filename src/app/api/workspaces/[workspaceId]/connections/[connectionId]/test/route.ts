import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";

type Context = { params: Promise<{ workspaceId: string; connectionId: string }> };
export async function POST(_request: Request, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, connectionId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const connection = await db.connection.findFirst({ where: { id: connectionId, workspaceId }, select: { id: true, connectorType: true, externalId: true, providerDeploymentId: true } });
  if (!connection || !connection.externalId || !connection.providerDeploymentId) return NextResponse.json({ error: "CONNECTION_NOT_FOUND" }, { status: 404 });
  try {
    const provider = await getWorkspaceAirbyteProvider(workspaceId, connection.providerDeploymentId);
    const result = await provider.testResource(connection.connectorType === "SOURCE" ? "source" : "destination", connection.externalId);
    await db.connection.updateMany({ where: { id: connectionId, workspaceId }, data: { status: result.ok ? "ACTIVE" : "ERROR" } });
    return NextResponse.json(result, { status: result.ok ? 200 : 422 });
  } catch {
    await db.connection.updateMany({ where: { id: connectionId, workspaceId }, data: { status: "ERROR" } });
    return NextResponse.json({ error: "PROVIDER_TEST_FAILED" }, { status: 502 });
  }
}
