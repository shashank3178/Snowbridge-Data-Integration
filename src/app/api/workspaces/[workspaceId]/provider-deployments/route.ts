import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { encryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";
import { validateSelfHostedAirbyteUrl } from "@/lib/airbyte-provider";
import { checkWorkspaceQuota } from "@/lib/plans";

type Context = { params: Promise<{ workspaceId: string }> };
const schema = z.discriminatedUnion("mode", [
  z.object({ name: z.string().trim().min(2).max(80), mode: z.literal("CLOUD"), externalWorkspaceId: z.string().uuid(), clientId: z.string().trim().min(1).max(500), clientSecret: z.string().min(1).max(2000) }),
  z.object({ name: z.string().trim().min(2).max(80), mode: z.literal("SELF_MANAGED"), externalWorkspaceId: z.string().min(1).max(200).default("default"), baseUrl: z.string().url(), apiToken: z.string().min(1).max(4000) }),
]);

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
    const baseUrl = input.mode === "CLOUD" ? "https://api.airbyte.com" : validateSelfHostedAirbyteUrl(input.baseUrl).origin;
    const encrypted = encryptAirbyteCredentials(input.mode === "CLOUD"
      ? { clientId: input.clientId, clientSecret: input.clientSecret }
      : { clientId: "self-managed", clientSecret: input.apiToken });
    const deployment = await db.providerDeployment.create({
      data: { workspaceId, name: input.name, mode: input.mode, baseUrl, externalWorkspaceId: input.externalWorkspaceId,
        credentialsCiphertext: encrypted.ciphertext, credentialsIv: encrypted.iv, credentialsAuthTag: encrypted.authTag, credentialKeyVersion: encrypted.keyVersion },
      select: { id: true, name: true, mode: true, baseUrl: true, externalWorkspaceId: true, status: true, createdAt: true },
    });
    return NextResponse.json({ deployment }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "PROVIDER_DEPLOYMENT_SAVE_FAILED";
    if (code.includes("Unique constraint")) return NextResponse.json({ error: "DEPLOYMENT_NAME_ALREADY_EXISTS" }, { status: 409 });
    if (code.startsWith("SELF_HOSTED") || code === "INVALID_SELF_HOSTED_AIRBYTE_URL") return NextResponse.json({ error: code }, { status: 400 });
    console.error("Failed to save provider deployment", code);
    return NextResponse.json({ error: "PROVIDER_DEPLOYMENT_SAVE_FAILED" }, { status: 500 });
  }
}
