import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { requireWorkspaceRole } from "@/lib/tenant";

type Context = { params: Promise<{ workspaceId: string; deploymentId: string }> };

export async function POST(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, deploymentId } = await params;
  try {
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]);
  } catch {
    return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 });
  }

  try {
    const provider = await getWorkspaceAirbyteProvider(workspaceId, deploymentId);
    const workspace = await provider.testConnection();
    await db.providerDeployment.updateMany({
      where: { id: deploymentId, workspaceId },
      data: { status: "ACTIVE", lastVerifiedAt: new Date(), lastError: null },
    });
    return NextResponse.json({ ok: true, workspace });
  } catch (error) {
    const safeCode = error instanceof Error ? error.message : "AIRBYTE_CONNECTION_FAILED";
    await db.providerDeployment.updateMany({
      where: { id: deploymentId, workspaceId },
      data: { status: "ERROR", lastError: safeCode.slice(0, 120) },
    }).catch(() => undefined);
    return NextResponse.json({ error: "AIRBYTE_CONNECTION_FAILED", code: safeCode }, { status: 502 });
  }
}
