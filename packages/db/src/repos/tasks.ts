import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { workerTasks, type TaskStatus, type TaskType } from "../schema/index";
import type { Db } from "../client";
import type { DbOrTx } from "../types";

export type WorkerTask = typeof workerTasks.$inferSelect;

const ACTIVE: TaskStatus[] = ["queued", "running"];
/** docs/data-model.md → worker_tasks: stale guard. */
export const STALE_QUEUED_MS = 10 * 60_000;
export const STALE_RUNNING_MS = 30 * 60_000;
const MAX_LOG_CHARS = 200_000;

/**
 * Queue a task. If a task of the same type and payload is already queued or running, return it
 * instead (`created: false`), so double clicks don't start two workers.
 */
export async function createTask(
  db: Db,
  type: TaskType,
  payload: Record<string, unknown>,
  now: Date,
): Promise<{ task: WorkerTask; created: boolean }> {
  return db.transaction(async (tx) => {
    // Serialize concurrent starts of the same type (released at commit).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`job-radar-task:${type}`}))`);
    const [existing] = await tx
      .select()
      .from(workerTasks)
      .where(
        and(
          eq(workerTasks.type, type),
          inArray(workerTasks.status, ACTIVE),
          sql`${workerTasks.payload} = ${JSON.stringify(payload)}::jsonb`,
          // Ignore stale rows: they're about to be failed by failStaleTasks.
          sql`${workerTasks.requestedAt} > ${new Date(now.getTime() - STALE_RUNNING_MS).toISOString()}::timestamptz`,
        ),
      )
      .orderBy(desc(workerTasks.requestedAt))
      .limit(1);
    if (existing) return { task: existing, created: false };
    const [task] = await tx.insert(workerTasks).values({ type, payload, status: "queued", requestedAt: now }).returning();
    return { task: task!, created: true };
  });
}

export async function getTask(db: DbOrTx, id: string): Promise<WorkerTask | null> {
  const [task] = await db.select().from(workerTasks).where(eq(workerTasks.id, id));
  return task ?? null;
}

export async function listActiveTasks(db: DbOrTx, type?: TaskType): Promise<WorkerTask[]> {
  return db
    .select()
    .from(workerTasks)
    .where(and(inArray(workerTasks.status, ACTIVE), type ? eq(workerTasks.type, type) : undefined))
    .orderBy(desc(workerTasks.requestedAt));
}

/** Worker picked the task up. False when it isn't `queued` any more (cancelled, already running). */
export async function markTaskRunning(db: DbOrTx, id: string, ghRunUrl: string | null, now: Date): Promise<boolean> {
  const rows = await db
    .update(workerTasks)
    .set({ status: "running", startedAt: now, ghRunUrl })
    .where(and(eq(workerTasks.id, id), eq(workerTasks.status, "queued")))
    .returning({ id: workerTasks.id });
  return rows.length > 0;
}

/** Append progress lines (the worker batches them, ≤ 1 write per second). Keeps the tail when huge. */
export async function appendTaskLog(db: DbOrTx, id: string, lines: readonly string[]): Promise<void> {
  if (lines.length === 0) return;
  const text = lines.map((l) => `${l}\n`).join("");
  await db
    .update(workerTasks)
    .set({ log: sql`right(${workerTasks.log} || ${text}, ${MAX_LOG_CHARS})` })
    .where(eq(workerTasks.id, id));
}

export async function finishTask(
  db: DbOrTx,
  id: string,
  input: { status: Extract<TaskStatus, "succeeded" | "failed" | "cancelled">; result?: unknown; error?: string | null; now: Date },
): Promise<void> {
  await db
    .update(workerTasks)
    .set({
      status: input.status,
      finishedAt: input.now,
      ...(input.result !== undefined ? { result: input.result } : {}),
      error: input.error?.slice(0, 2000) ?? null,
    })
    .where(eq(workerTasks.id, id));
}

/** Fail tasks stuck in `queued` (> 10 min) or `running` (> 30 min). Returns how many. */
export async function failStaleTasks(db: DbOrTx, now: Date): Promise<number> {
  const queuedBefore = new Date(now.getTime() - STALE_QUEUED_MS);
  const runningBefore = new Date(now.getTime() - STALE_RUNNING_MS);
  const rows = await db
    .update(workerTasks)
    .set({ status: "failed", finishedAt: now, error: "stuck: the worker never finished this task" })
    .where(
      or(
        and(eq(workerTasks.status, "queued"), lt(workerTasks.requestedAt, queuedBefore)),
        and(eq(workerTasks.status, "running"), sql`coalesce(${workerTasks.startedAt}, ${workerTasks.requestedAt}) < ${runningBefore.toISOString()}::timestamptz`),
      ),
    )
    .returning({ id: workerTasks.id });
  return rows.length;
}
