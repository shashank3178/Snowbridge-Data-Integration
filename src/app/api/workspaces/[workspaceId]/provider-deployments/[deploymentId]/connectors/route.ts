import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { requireWorkspaceMembership } from "@/lib/tenant";

type Context = { params: Promise<{ workspaceId: string; deploymentId: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, deploymentId } = await params;
  try {
    await requireWorkspaceMembership(user.id, workspaceId);
    const provider = await getWorkspaceAirbyteProvider(workspaceId, deploymentId);
    const [sources, destinations] = await Promise.all([
      provider.listSourceDefinitions(),
      provider.listDestinationDefinitions(),
    ]);
    return NextResponse.json({ sources, destinations });
  } catch (error) {
    const code = error instanceof Error ? error.message : "CONNECTOR_CATALOG_UNAVAILABLE";
    if (code === "WORKSPACE_ACCESS_DENIED") {
      return NextResponse.json({ error: code }, { status: 403 });
    }
    if (code === "PROVIDER_DEPLOYMENT_NOT_FOUND") {
      return NextResponse.json({ error: code }, { status: 404 });
    }
    return NextResponse.json({ error: "CONNECTOR_CATALOG_UNAVAILABLE", code }, { status: 502 });
  }
}
