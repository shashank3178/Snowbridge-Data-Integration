import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceMembership } from "@/lib/tenant";
import { db } from "@/lib/db";
import { PLAN_LIMITS } from "@/lib/plans";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(_request: Request, { params }: Context) {
 const user = await getCurrentUser(); if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
 const { workspaceId } = await params;
 try { await requireWorkspaceMembership(user.id, workspaceId); } catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
 const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { planKey: true, subscriptionStatus: true, currentPeriodEnd: true } });
 if (!workspace) return NextResponse.json({ error: "WORKSPACE_NOT_FOUND" }, { status: 404 });
 const plan = workspace.planKey in PLAN_LIMITS ? workspace.planKey as keyof typeof PLAN_LIMITS : "free";
 return NextResponse.json({ ...workspace, limits: PLAN_LIMITS[plan] });
}
