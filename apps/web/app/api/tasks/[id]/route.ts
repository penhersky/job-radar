import { getTask } from "@job-radar/db";
import { found, getRoute, noQuery, uuidParam } from "@/lib/server/route";

export const dynamic = "force-dynamic";

/** Polled by <TaskStatus> every 3 s while the task is queued or running. */
export const GET = getRoute(noQuery, async ({ db, params }) => found(await getTask(db, uuidParam(params, "task")), "task"));
