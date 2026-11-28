import { undoApplicationFromJob } from "@job-radar/db";
import { found, route, uuidParam } from "@/lib/server/route";

export const dynamic = "force-dynamic";

/** Undo Apply (only a draft created from a job). */
export const DELETE = route({}, async ({ db, params }) =>
  found(await undoApplicationFromJob(db, uuidParam(params, "application"), new Date()), "application"),
);
