import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { encryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { validateSelfHostedAirbyteUrl } from "@/lib/airbyte-provider";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string; deploymentId: string }> };
const schema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("CLOUD"), clientId: z.string().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
  z.object({ mode: z.literal("SELF_MANAGED"), baseUrl: z.string().url().optional(), clientId: z.string().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
]);

export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, deploymentId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  const existing = await db.providerDeployment.findFirst({ where: { id: deploymentId, workspaceId }, select: { id: true, mode: true, baseUrl: true } });
  if (!existing) return NextResponse.json({ error: "PROVIDER_DEPLOYMENT_NOT_FOUND" }, { status: 404 });
  if (existing.mode === "MANAGED_CLOUD") return NextResponse.json({ error: "MANAGED_CLOUD_CREDENTIALS_ARE_OPERATOR_MANAGED" }, { status: 409 });
  if (existing.mode !== parsed.data.mode) return NextResponse.json({ error: "PROVIDER_MODE_CANNOT_BE_CHANGED" }, { status: 409 });
  try {
    const baseUrl = parsed.data.mode === "SELF_MANAGED" && parsed.data.baseUrl
      ? validateSelfHostedAirbyteUrl(parsed.data.baseUrl).origin : existing.baseUrl;
    const encrypted = encryptAirbyteCredentials({ clientId: parsed.data.clientId, clientSecret: parsed.data.clientSecret });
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
