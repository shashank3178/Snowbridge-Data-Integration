export type PlanKey = "free" | "pro" | "enterprise";
export type QuotaMetric = "pipelines" | "provider_deployments" | "monthly_sync_runs";

export const PLAN_LIMITS: Record<PlanKey, Record<QuotaMetric, number>> = {
  free: { pipelines: 2, provider_deployments: 1, monthly_sync_runs: 100 },
  pro: { pipelines: 25, provider_deployments: 10, monthly_sync_runs: 5000 },
  enterprise: { pipelines: Number.MAX_SAFE_INTEGER, provider_deployments: Number.MAX_SAFE_INTEGER, monthly_sync_runs: Number.MAX_SAFE_INTEGER },
};

export async function checkWorkspaceQuota(workspaceId: string, metric: QuotaMetric) {
  const { db } = await import("@/lib/db");
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { planKey: true } });
  if (!workspace) throw new Error("WORKSPACE_NOT_FOUND");
  const plan = (workspace.planKey in PLAN_LIMITS ? workspace.planKey : "free") as PlanKey;
  const limit = PLAN_LIMITS[plan][metric];
  let current = 0;
  if (metric === "pipelines") current = await db.pipeline.count({ where: { workspaceId, status: { not: "DELETED" } } });
  if (metric === "provider_deployments") current = await db.providerDeployment.count({ where: { workspaceId } });
  if (metric === "monthly_sync_runs") {
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const records = await db.usageRecord.aggregate({ where: { workspaceId, metric: "successful_sync_runs", periodStart }, _sum: { quantity: true } });
    current = Number(records._sum.quantity ?? 0n);
  }
  return { plan, metric, current, limit, allowed: current < limit };
}

export async function assertWorkspaceQuota(workspaceId: string, metric: QuotaMetric) {
  const result = await checkWorkspaceQuota(workspaceId, metric);
  if (!result.allowed) throw new Error("PLAN_QUOTA_EXCEEDED");
  return result;
}
