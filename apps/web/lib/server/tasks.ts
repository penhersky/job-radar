import "server-only";
import { GithubDispatchEnvSchema, parseEnv } from "@job-radar/config";
import { createTask, finishTask, type Db, type TaskType, type WorkerTask } from "@job-radar/db";

export class DispatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DispatchError";
  }
}

/** POST …/actions/workflows/task.yml/dispatches (docs/web-ui.md → Worker tasks). */
export async function dispatchTaskWorkflow(taskId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const env = parseEnv(GithubDispatchEnvSchema, process.env);
  const res = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/task.yml/dispatches`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "JobRadar/0.1 (+personal job search)",
    },
    body: JSON.stringify({ ref: "main", inputs: { task_id: taskId } }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new DispatchError(`GitHub dispatch failed: ${res.status} ${body?.message ?? res.statusText}`);
  }
}

/**
 * Queue a worker task and start the GitHub workflow for it. A task with the same type and payload that's
 * already queued or running is returned instead (no duplicates). A dispatch error fails the task.
 */
export async function startTask(
  db: Db,
  type: TaskType,
  payload: Record<string, unknown>,
  deps: { dispatch?: (taskId: string) => Promise<void>; now?: Date } = {},
): Promise<{ task: WorkerTask; created: boolean }> {
  const now = deps.now ?? new Date();
  const { task, created } = await createTask(db, type, payload, now);
  if (!created) return { task, created };
  try {
    await (deps.dispatch ?? dispatchTaskWorkflow)(task.id);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await finishTask(db, task.id, { status: "failed", error, now: new Date() });
    return { task: { ...task, status: "failed", error }, created };
  }
  return { task, created };
}
