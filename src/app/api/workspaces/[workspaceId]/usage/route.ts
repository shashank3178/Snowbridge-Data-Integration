import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { requireWorkspaceRole } from "@/lib/tenant";
import { getUsage } from "@/lib/usage";
import { checkWorkspaceQuota, PLAN_LIMITS } from "@/lib/plans";

type Context = { params: Promise<{ workspaceId: string }> };
const schema = z.object({ periodStart: z.string().datetime() });

export async function GET(request: NextRequest, { params }: Context) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  const { workspaceId } = await params;
  try { await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]); }
  catch { return NextResponse.json({ error: "WORKSPACE_ACCESS_DENIED" }, { status: 403 }); }
  const parsed = schema.safeParse({ periodStart: request.nextUrl.searchParams.get("periodStart") });
  if (!parsed.success) return NextResponse.json({ error: "INVALID_QUERY", details: parsed.error.flatten() }, { status: 400 });
  const periodStart = new Date(parsed.data.periodStart);
  const [usage, quotas] = await Promise.all([
    getUsage(workspaceId, periodStart),
    Promise.all((["pipelines", "provider_deployments", "monthly_sync_runs"] as const).map(metric => checkWorkspaceQuota(workspaceId, metric))),
  ]);
  return NextResponse.json({ usage, quotas, plans: PLAN_LIMITS });
}
