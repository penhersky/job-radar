import { eq, inArray, lt } from "drizzle-orm";
import { runs, runSourceResults, type RunStatus, type RunTrigger } from "../schema/index";
import type { DbOrTx } from "../types";
import { chunk } from "./values";

export async function startRun(db: DbOrTx, input: { trigger: RunTrigger; taskId?: string | null; now: Date }): Promise<string> {
  const [row] = await db
    .insert(runs)
    .values({ trigger: input.trigger, taskId: input.taskId ?? null, startedAt: input.now })
    .returning({ id: runs.id });
  return row!.id;
}

export interface RunCounters {
  sourcesTotal: number;
  sourcesOk: number;
  sourcesFailed: number;
  jobsFetched: number;
  jobsNew: number;
  jobsNewMatching: number;
  jobsClosed: number;
}

export async function finishRun(
  db: DbOrTx,
  id: string,
  input: { status: Exclude<RunStatus, "running">; counters: RunCounters; error?: string | null; finishedAt: Date },
): Promise<void> {
  await db
    .update(runs)
    .set({ ...input.counters, status: input.status, error: input.error?.slice(0, 2000) ?? null, finishedAt: input.finishedAt })
    .where(eq(runs.id, id));
}

export interface SourceResultRow {
  sourceId: string;
  ok: boolean;
  jobCount: number;
  newCount: number;
  durationMs: number;
  error?: string | null;
}

export async function insertRunSourceResults(db: DbOrTx, runId: string, rows: readonly SourceResultRow[]): Promise<void> {
  for (const part of chunk(rows)) {
    await db.insert(runSourceResults).values(
      part.map((r) => ({ ...r, runId, error: r.error?.slice(0, 500) ?? null })),
    );
  }
}

/** Retention for per-source results, by the run's start time. Returns rows deleted. */
export async function deleteRunSourceResultsBefore(db: DbOrTx, cutoff: Date): Promise<number> {
  const old = db.select({ id: runs.id }).from(runs).where(lt(runs.startedAt, cutoff));
  const deleted = await db.delete(runSourceResults).where(inArray(runSourceResults.runId, old)).returning({ id: runSourceResults.runId });
  return deleted.length;
}
