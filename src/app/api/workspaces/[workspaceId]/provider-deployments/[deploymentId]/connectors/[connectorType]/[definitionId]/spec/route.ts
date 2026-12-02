import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";

type Context = { params: Promise<{ workspaceId: string; deploymentId: string; connectorType: string; definitionId: string }> };
export async function GET(_request: Request, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, deploymentId, connectorType, definitionId } = await params;
  try {
    await requireWorkspaceMembership(user.id, workspaceId);
    if (connectorType !== "sources" && connectorType !== "destinations") return NextResponse.json({ error: "INVALID_CONNECTOR_TYPE" }, { status: 400 });
    const provider = await getWorkspaceAirbyteProvider(workspaceId, deploymentId);
    const specification = await provider.getConnectorSpecification(connectorType === "sources" ? "source" : "destination", definitionId);
    return NextResponse.json({ specification });
  } catch (error) {
    const code = error instanceof Error ? error.message : "CONNECTOR_SPEC_UNAVAILABLE";
    return NextResponse.json({ error: "CONNECTOR_SPEC_UNAVAILABLE", code: code === "WORKSPACE_ACCESS_DENIED" ? code : "PROVIDER_REQUEST_FAILED" }, { status: code === "WORKSPACE_ACCESS_DENIED" ? 403 : 502 });
  }
}
