import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth0 } from "@/lib/auth0";

type Context = { params: Promise<{ workspaceId: string }> };
function isPlatformAdmin(subject?: string) {
  const admins = (process.env.PLATFORM_ADMIN_AUTH0_SUBJECTS ?? "").split(",").map(value => value.trim()).filter(Boolean);
  return Boolean(subject && admins.includes(subject));
}

export async function GET(_request: Request, { params }: Context) {
  const session = await auth0.getSession();
  if (!isPlatformAdmin(session?.user?.sub)) return NextResponse.json({ error: "PLATFORM_ADMIN_REQUIRED" }, { status: 403 });
  const { workspaceId } = await params;
  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true, name: true, slug: true, planKey: true, subscriptionStatus: true, currentPeriodEnd: true, createdAt: true,
      memberships: { select: { role: true, createdAt: true, user: { select: { id: true, email: true, name: true } } } },
      providerDeployments: { select: { id: true, name: true, mode: true, externalWorkspaceId: true, status: true, lastVerifiedAt: true, lastError: true } },
      pipelines: { where: { status: { not: "DELETED" } }, select: { id: true, name: true, status: true, createdAt: true, _count: { select: { runs: true } } } },
    },
  });
  if (!workspace) return NextResponse.json({ error: "WORKSPACE_NOT_FOUND" }, { status: 404 });
  const [recentRuns, auditLogs, usage] = await Promise.all([
    db.pipelineRun.findMany({ where: { pipeline: { workspaceId } }, take: 25, orderBy: { createdAt: "desc" }, select: { id: true, pipelineId: true, status: true, error: true, createdAt: true, finishedAt: true } }),
    db.auditLog.findMany({ where: { workspaceId }, take: 50, orderBy: { createdAt: "desc" }, select: { id: true, actorUserId: true, action: true, resourceType: true, resourceId: true, createdAt: true } }),
    db.usageRecord.aggregate({ where: { workspaceId }, _sum: { quantity: true } }),
  ]);
  return NextResponse.json({ workspace, recentRuns, auditLogs, usage: { totalRecordedQuantity: (usage._sum.quantity ?? 0n).toString() } });
}
