import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { encryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";

type Context = { params: Promise<{ workspaceId: string }> };
const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  mode: z.literal("CLOUD").default("CLOUD"),
  externalWorkspaceId: z.string().uuid(),
  clientId: z.string().trim().min(1).max(500),
  clientSecret: z.string().min(1).max(2000),
});

export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try {
    await requireWorkspaceMembership(user.id, workspaceId);
  } catch {
    return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 });
  }

  const deployments = await db.providerDeployment.findMany({
    where: { workspaceId },
    select: {
      id: true,
      name: true,
      mode: true,
      externalWorkspaceId: true,
      status: true,
      lastVerifiedAt: true,
      lastError: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ deployments });
}

export async function POST(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try {
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
  } catch {
    return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 });
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const encrypted = encryptAirbyteCredentials({
      clientId: parsed.data.clientId,
      clientSecret: parsed.data.clientSecret,
    });
    const deployment = await db.providerDeployment.create({
      data: {
        workspaceId,
        name: parsed.data.name,
        mode: "CLOUD",
        baseUrl: "https://api.airbyte.com",
        externalWorkspaceId: parsed.data.externalWorkspaceId,
        credentialsCiphertext: encrypted.ciphertext,
        credentialsIv: encrypted.iv,
        credentialsAuthTag: encrypted.authTag,
        credentialKeyVersion: encrypted.keyVersion,
      },
      select: {
        id: true,
        name: true,
        mode: true,
        externalWorkspaceId: true,
        status: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ deployment }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("Unique constraint")) {
      return NextResponse.json({ error: "DEPLOYMENT_NAME_ALREADY_EXISTS" }, { status: 409 });
    }
    console.error("Failed to save Airbyte deployment", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "PROVIDER_DEPLOYMENT_SAVE_FAILED" }, { status: 500 });
  }
}
