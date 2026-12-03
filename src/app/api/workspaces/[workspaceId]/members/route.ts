import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership, requireWorkspaceRole } from "@/lib/tenant";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string }> };
const addSchema = z.object({ email: z.string().email().max(320), role: z.enum(["ADMIN", "BUILDER", "VIEWER"]).default("VIEWER") });
export async function GET(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const members = await db.membership.findMany({ where: { workspaceId }, include: { user: { select: { id: true, email: true, name: true, avatarUrl: true } } }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ members: members.map(m => ({ id: m.id, role: m.role, createdAt: m.createdAt, user: m.user })) });
}
export async function POST(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const actor = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId } }, select: { role: true } });
  const parsed = addSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  if (actor?.role === "ADMIN" && parsed.data.role === "ADMIN") return NextResponse.json({ error: "ONLY_OWNER_CAN_GRANT_ADMIN" }, { status: 403 });
  const target = await db.user.findUnique({ where: { email: parsed.data.email.toLowerCase() }, select: { id: true, email: true } });
  if (!target) return NextResponse.json({ error: "USER_MUST_SIGN_IN_BEFORE_INVITATION" }, { status: 404 });
  const membership = await db.membership.upsert({
    where: { userId_workspaceId: { userId: target.id, workspaceId } },
    create: { userId: target.id, workspaceId, role: parsed.data.role },
    update: { role: parsed.data.role },
    select: { id: true, role: true, createdAt: true },
  });
  await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "workspace.member_added", resourceType: "membership", resourceId: membership.id });
  return NextResponse.json({ membership, user: target }, { status: 201 });
}
