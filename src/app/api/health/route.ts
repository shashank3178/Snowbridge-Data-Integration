import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    const heartbeat = await db.workerHeartbeat.findUnique({ where: { name: "pipeline-worker" }, select: { lastSeenAt: true } });
    const workerHealthy = Boolean(heartbeat && Date.now() - heartbeat.lastSeenAt.getTime() < 90_000);
    const status = workerHealthy ? "ok" : "degraded";
    return NextResponse.json({ status, service: "snowbridge-web", dependencies: { postgres: "ok", worker: workerHealthy ? "ok" : "stale_or_not_started" }, timestamp: new Date().toISOString() }, { status: workerHealthy ? 200 : 503 });
  } catch {
    return NextResponse.json({ status: "degraded", service: "snowbridge-web", dependencies: { postgres: "error", worker: "unknown" }, timestamp: new Date().toISOString() }, { status: 503 });
  }
}
