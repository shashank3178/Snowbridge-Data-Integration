import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auth0 } from "@/lib/auth0";

export async function GET() {
  const session = await auth0.getSession();
  const subject = session?.user?.sub;
  const admins = (process.env.PLATFORM_ADMIN_AUTH0_SUBJECTS ?? "").split(",").map(x => x.trim()).filter(Boolean);
  if (!subject || !admins.includes(subject)) return NextResponse.json({ error: "PLATFORM_ADMIN_REQUIRED" }, { status: 403 });
  const [workspaces, users, pipelines, runs] = await Promise.all([
    db.workspace.count(), db.user.count(), db.pipeline.count({ where: { status: { not: "DELETED" } } }), db.pipelineRun.count(),
  ]);
  const latest = await db.workspace.findMany({ take: 50, orderBy: { createdAt: "desc" }, select: { id: true, name: true, slug: true, planKey: true, subscriptionStatus: true, createdAt: true, _count: { select: { memberships: true, pipelines: true } } } });
  return NextResponse.json({ metrics: { workspaces, users, pipelines, runs }, workspaces: latest });
}
