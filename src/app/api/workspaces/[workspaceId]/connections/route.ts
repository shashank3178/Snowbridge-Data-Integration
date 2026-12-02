import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";
import { getWorkspaceAirbyteProvider } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";
import { consumeRateLimit } from "@/lib/rate-limit";

type Context = { params: Promise<{ workspaceId: string }> };
const createSchema = z.object({
  name: z.string().trim().min(2).max(100),
  providerDeploymentId: z.string().min(1),
  connectorType: z.enum(["SOURCE", "DESTINATION"]),
  connectorDefinitionId: z.string().min(1),
  configuration: z.record(z.string(), z.unknown()),
});

export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const connections = await db.connection.findMany({
    where: { workspaceId },
    select: { id: true, name: true, provider: true, providerDeploymentId: true, connectorType: true, connectorDefinitionId: true, externalId: true, status: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ connections });
}

export async function POST(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "BUILDER"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  const rate = await consumeRateLimit(`connections:create:${user.id}`, 20, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "RATE_LIMITED", retryAfterSeconds: rate.retryAfterSeconds }, { status: 429 });
  const input = parsed.data;
  let provider: Awaited<ReturnType<typeof getWorkspaceAirbyteProvider>> | undefined;
  let createdResource: { id: string } | undefined;
  try {
    provider = await getWorkspaceAirbyteProvider(workspaceId, input.providerDeploymentId);
    const resource = input.connectorType === "SOURCE"
      ? await provider.createSource({ name: input.name, definitionId: input.connectorDefinitionId, configuration: input.configuration })
      : await provider.createDestination({ name: input.name, definitionId: input.connectorDefinitionId, configuration: input.configuration });
    createdResource = resource;
    const connection = await db.connection.create({
      data: { workspaceId, name: input.name, provider: "airbyte", providerDeploymentId: input.providerDeploymentId, connectorType: input.connectorType, connectorDefinitionId: input.connectorDefinitionId, externalId: resource.id, status: "ACTIVE" },
      select: { id: true, name: true, connectorType: true, providerDeploymentId: true, status: true, createdAt: true },
    });
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "connection.created", resourceType: input.connectorType.toLowerCase(), resourceId: connection.id }).catch(() => undefined);
    return NextResponse.json({ connection }, { status: 201 });
  } catch (error) {
    if (provider && createdResource) await provider.deleteResource(input.connectorType === "SOURCE" ? "source" : "destination", createdResource.id).catch(() => undefined);
    const code = error instanceof Error ? error.message : "PROVIDER_RESOURCE_CREATE_FAILED";
    return NextResponse.json({ error: "PROVIDER_RESOURCE_CREATE_FAILED", code: code.startsWith("AIRBYTE_") ? code : "PROVIDER_REQUEST_FAILED" }, { status: 502 });
  }
  }
}
