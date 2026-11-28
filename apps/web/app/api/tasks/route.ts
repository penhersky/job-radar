import { failStaleTasks, listActiveTasks } from "@job-radar/db";
import { StartTaskBody, TasksQuery } from "@/lib/api/contracts";
import { getRoute, reply, writeRoute } from "@/lib/server/route";
import { startTask } from "@/lib/server/tasks";

export const dynamic = "force-dynamic";

/** Active (queued/running) tasks, optionally of one type. Stale ones are failed first. */
export const GET = getRoute(TasksQuery, async ({ db, query }) => {
  await failStaleTasks(db, new Date());
  return { items: await listActiveTasks(db, query.type) };
});

/** Start a worker task (Run scan, detect, test_source) through GitHub workflow_dispatch. */
export const POST = writeRoute(StartTaskBody, async ({ db, body }) => {
  const result = await startTask(db, body.type, body.payload as Record<string, unknown>);
  return reply(result.created ? 201 : 200, result);
});
