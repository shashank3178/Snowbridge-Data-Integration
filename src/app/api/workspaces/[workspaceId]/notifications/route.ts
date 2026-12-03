import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership } from "@/lib/tenant";

type Context = { params: Promise<{ workspaceId: string }> };
const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), unreadOnly: z.enum(["true", "false"]).default("false") });
export async function GET(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_QUERY" }, { status: 400 });
  const notifications = await db.notification.findMany({ where: { workspaceId, ...(parsed.data.unreadOnly === "true" ? { readAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: parsed.data.limit });
  return NextResponse.json({ notifications });
}
export async function PATCH(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceMembership(user.id, workspaceId); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const body = z.object({ notificationId: z.string().min(1), read: z.boolean().default(true) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  const result = await db.notification.updateMany({ where: { id: body.data.notificationId, workspaceId }, data: { readAt: body.data.read ? new Date() : null } });
  return result.count ? NextResponse.json({ success: true }) : NextResponse.json({ error: "NOTIFICATION_NOT_FOUND" }, { status: 404 });
}
