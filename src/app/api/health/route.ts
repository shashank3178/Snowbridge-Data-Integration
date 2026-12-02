import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", service: "snowbridge-web", dependencies: { postgres: "ok", pgBoss: "shared-postgres" }, timestamp: new Date().toISOString() });
  } catch {
    return NextResponse.json({ status: "degraded", service: "snowbridge-web", dependencies: { postgres: "error" }, timestamp: new Date().toISOString() }, { status: 503 });
  }
}
