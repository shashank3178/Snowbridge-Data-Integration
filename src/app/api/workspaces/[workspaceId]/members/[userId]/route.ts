import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { writeAuditEvent } from "@/lib/audit";

type Context = { params: Promise<{ workspaceId: string; userId: string }> };
const schema = z.object({ role: z.enum(["OWNER", "ADMIN", "BUILDER", "VIEWER"]) });
export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, userId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const actor = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId } }, select: { role: true } });
  const target = await db.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId } }, select: { id: true, role: true } });
  if (!target) return NextResponse.json({ error: "MEMBER_NOT_FOUND" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  if (actor?.role !== "OWNER" && (target.role === "OWNER" || target.role === "ADMIN" || parsed.data.role === "OWNER" || parsed.data.role === "ADMIN")) {
    return NextResponse.json({ error: "ONLY_OWNER_CAN_CHANGE_ADMINISTRATORS" }, { status: 403 });
  }
  if (target.role === "OWNER" && parsed.data.role !== "OWNER") {
    const owners = await db.membership.count({ where: { workspaceId, role: "OWNER" } });
    if (owners <= 1) return NextResponse.json({ error: "WORKSPACE_REQUIRES_AN_OWNER" }, { status: 409 });
  }
  const membership = await db.membership.update({ where: { id: target.id }, data: { role: parsed.data.role }, select: { id: true, role: true } });
  await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "workspace.member_role_changed", resourceType: "membership", resourceId: target.id, metadata: { role: parsed.data.role } });
  return NextResponse.json({ membership });
}
export async function DELETE(_request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId, userId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const actor = await db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId } }, select: { role: true } });
  const target = await db.membership.findUnique({ where: { userId_workspaceId: { userId, workspaceId } }, select: { id: true, role: true } });
  if (!target) return NextResponse.json({ error: "MEMBER_NOT_FOUND" }, { status: 404 });
  if (actor?.role !== "OWNER" && target.role !== "BUILDER" && target.role !== "VIEWER") return NextResponse.json({ error: "ONLY_OWNER_CAN_REMOVE_ADMINISTRATORS" }, { status: 403 });
  if (target.role === "OWNER" && (await db.membership.count({ where: { workspaceId, role: "OWNER" } })) <= 1) return NextResponse.json({ error: "WORKSPACE_REQUIRES_AN_OWNER" }, { status: 409 });
  await db.membership.delete({ where: { id: target.id } });
  await writeAuditEvent({ workspaceId, actorUserId: user.id, action: "workspace.member_removed", resourceType: "membership", resourceId: target.id });
  return NextResponse.json({ success: true });
}
