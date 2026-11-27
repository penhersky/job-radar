import type { Db } from "../client";

export const SCAN_LOCK = "job-radar-scan";

export type LockResult<T> = { acquired: true; value: T } | { acquired: false };

/**
 * Run `fn` while holding a session-level advisory lock on one reserved connection.
 * Returns `{ acquired: false }` immediately if another session holds it.
 * Needs a session-capable connection (Supabase session pooler / direct), not the transaction pooler.
 */
export async function withAdvisoryLock<T>(db: Db, name: string, fn: () => Promise<T>): Promise<LockResult<T>> {
  const conn = await db.$client.reserve();
  try {
    const [row] = await conn<{ got: boolean }[]>`select pg_try_advisory_lock(hashtext(${name})) as got`;
    if (!row?.got) return { acquired: false };
    try {
      return { acquired: true, value: await fn() };
    } finally {
      await conn`select pg_advisory_unlock(hashtext(${name}))`;
    }
  } finally {
    conn.release();
  }
}

export const withScanLock = <T>(db: Db, fn: () => Promise<T>) => withAdvisoryLock(db, SCAN_LOCK, fn);
