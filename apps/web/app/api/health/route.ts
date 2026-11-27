import { NextResponse } from "next/server";
import { EnvError } from "@job-radar/config";
import { pingDb } from "@job-radar/db";
import { getDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { latencyMs } = await pingDb(getDb());
    return NextResponse.json({ ok: true, latencyMs });
  } catch (err) {
    console.error("[health]", err);
    const error = err instanceof EnvError ? err.message : "database unreachable";
    return NextResponse.json({ ok: false, error }, { status: 503 });
  }
}
