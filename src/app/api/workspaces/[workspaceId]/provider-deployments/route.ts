import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { encryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";
import { validateSelfHostedAirbyteUrl } from "@/lib/airbyte-provider";
import { checkWorkspaceQuota } from "@/lib/plans";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string }> };
const schema = z.discriminatedUnion("mode", [
  z.object({ name: z.string().trim().min(2).max(80), mode: z.literal("MANAGED_CLOUD") }),
  z.object({ name: z.string().trim().min(2).max(80), mode: z.literal("CLOUD"), externalWorkspaceId: z.string().uuid(), clientId: z.string().trim().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
  z.object({ name: z.string().trim().min(2).max(80), mode: z.literal("SELF_MANAGED"), externalWorkspaceId: z.string().min(1).max(200).default("default"), baseUrl: z.string().url(), clientId: z.string().trim().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
]);

async function createManagedWorkspace(name: string) {
  const clientId = process.env.AIRBYTE_MANAGED_CLIENT_ID;
  const clientSecret = process.env.AIRBYTE_MANAGED_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("MANAGED_AIRBYTE_NOT_CONFIGURED");
  const tokenResponse = await fetch("https://api.airbyte.com/v1/applications/token", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, "grant-type": "client_credentials" }),
    cache: "no-store",
  });
  if (!tokenResponse.ok) throw new Error("MANAGED_AIRBYTE_AUTH_FAILED");
  const tokenData = await tokenResponse.json() as { access_token?: string };
  if (!tokenData.access_token) throw new Error("MANAGED_AIRBYTE_TOKEN_MISSING");
  const organizationId = process.env.AIRBYTE_MANAGED_ORGANIZATION_ID;
  const response = await fetch("https://api.airbyte.com/v1/workspaces", {
    method: "POST",
    headers: { authorization: `Bearer ${tokenData.access_token}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ name, ...(organizationId ? { organizationId } : {}) }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("MANAGED_AIRBYTE_WORKSPACE_CREATE_FAILED");
  const data = await response.json() as { workspaceId?: string; id?: string };
  const workspaceId = data.workspaceId ?? data.id;
  if (!workspaceId) throw new Error("MANAGED_AIRBYTE_WORKSPACE_ID_MISSING");
  return { workspaceId, credentials: { clientId, clientSecret } };
}

export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const deployments = await db.providerDeployment.findMany({
    where: { workspaceId },
    select: { id: true, name: true, mode: true, baseUrl: true, externalWorkspaceId: true, status: true, lastVerifiedAt: true, lastError: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ deployments });
}

export async function POST(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  const quota = await checkWorkspaceQuota(workspaceId, "provider_deployments");
  if (!quota.allowed) return NextResponse.json({ error: "PLAN_QUOTA_EXCEEDED", quota }, { status: 402 });

  try {
    const input = parsed.data;
    let mode = input.mode;
    let baseUrl = "https://api.airbyte.com";
    let externalWorkspaceId: string;
    let credentials: { clientId: string; clientSecret: string };
    if (input.mode === "MANAGED_CLOUD") {
      const managed = await createManagedWorkspace(input.name);
      externalWorkspaceId = managed.workspaceId;
      credentials = managed.credentials;
    } else if (input.mode === "CLOUD") {
      externalWorkspaceId = input.externalWorkspaceId;
      credentials = { clientId: input.clientId, clientSecret: input.clientSecret };
    } else {
      baseUrl = validateSelfHostedAirbyteUrl(input.baseUrl).origin;
      externalWorkspaceId = input.externalWorkspaceId;
      credentials = { clientId: input.clientId, clientSecret: input.clientSecret };
    }
    const encrypted = encryptAirbyteCredentials(credentials);
    const deployment = await db.providerDeployment.create({
      data: { workspaceId, name: input.name, mode, baseUrl, externalWorkspaceId,
        credentialsCiphertext: encrypted.ciphertext, credentialsIv: encrypted.iv, credentialsAuthTag: encrypted.authTag, credentialKeyVersion: encrypted.keyVersion },
      select: { id: true, name: true, mode: true, baseUrl: true, externalWorkspaceId: true, status: true, createdAt: true },
    });
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "provider_deployment.created", resourceType: "provider_deployment", resourceId: deployment.id, metadata: { mode } });
    return NextResponse.json({ deployment }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "PROVIDER_DEPLOYMENT_SAVE_FAILED";
    if (code.includes("Unique constraint")) return NextResponse.json({ error: "DEPLOYMENT_NAME_ALREADY_EXISTS" }, { status: 409 });
    if (code.startsWith("SELF_HOSTED") || code === "INVALID_SELF_HOSTED_AIRBYTE_URL") return NextResponse.json({ error: code }, { status: 400 });
    if (code.startsWith("MANAGED_AIRBYTE")) return NextResponse.json({ error: code }, { status: 503 });
    console.error("Failed to save provider deployment", code);
    return NextResponse.json({ error: "PROVIDER_DEPLOYMENT_SAVE_FAILED" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const body = z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("CLOUD"), clientId: z.string().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
    z.object({ mode: z.literal("SELF_MANAGED"), baseUrl: z.string().url().optional(), clientId: z.string().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
  ]).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "INVALID_INPUT", details: body.error.flatten() }, { status: 400 });
  const { deploymentId } = await params as { workspaceId: string; deploymentId: string };
  const existing = await db.providerDeployment.findFirst({ where: { id: deploymentId, workspaceId }, select: { id: true, mode: true, baseUrl: true } });
  if (!existing) return NextResponse.json({ error: "PROVIDER_DEPLOYMENT_NOT_FOUND" }, { status: 404 });
  if (existing.mode === "MANAGED_CLOUD") return NextResponse.json({ error: "MANAGED_CLOUD_CREDENTIALS_ARE_OPERATOR_MANAGED" }, { status: 409 });
  if (existing.mode !== body.data.mode) return NextResponse.json({ error: "PROVIDER_MODE_CANNOT_BE_CHANGED" }, { status: 409 });
  try {
    const baseUrl = body.data.mode === "SELF_MANAGED" && body.data.baseUrl ? validateSelfHostedAirbyteUrl(body.data.baseUrl).origin : existing.baseUrl;
    const encrypted = encryptAirbyteCredentials({ clientId: body.data.clientId, clientSecret: body.data.clientSecret });
    const deployment = await db.providerDeployment.update({
      where: { id: deploymentId },
      data: { baseUrl, credentialsCiphertext: encrypted.ciphertext, credentialsIv: encrypted.iv, credentialsAuthTag: encrypted.authTag, credentialKeyVersion: encrypted.keyVersion, status: "PENDING", lastVerifiedAt: null, lastError: null },
      select: { id: true, name: true, mode: true, status: true, updatedAt: true },
    });
    await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "provider_deployment.credentials_rotated", resourceType: "provider_deployment", resourceId: deploymentId });
    return NextResponse.json({ deployment });
  } catch (error) {
    const code = error instanceof Error ? error.message : "CREDENTIAL_ROTATION_FAILED";
    return NextResponse.json({ error: code.startsWith("SELF_HOSTED") ? code : "CREDENTIAL_ROTATION_FAILED" }, { status: 400 });
  }
}
