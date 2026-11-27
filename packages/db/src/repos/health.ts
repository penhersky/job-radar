import { sql } from "drizzle-orm";
import type { Db } from "../client";

/** `select 1` round trip; used by /api/health. */
export async function pingDb(db: Db): Promise<{ ok: true; latencyMs: number }> {
  const started = performance.now();
  await db.execute(sql`select 1`);
  return { ok: true, latencyMs: Math.round(performance.now() - started) };
}
