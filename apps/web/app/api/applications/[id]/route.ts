import { getApplication, undoApplicationFromJob, updateApplication } from "@job-radar/db";
import { ApplicationPatchBody } from "@/lib/api/contracts";
import { found, getRoute, noQuery, route, uuidParam, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => found(await getApplication(db, uuidParam(params, "application")), "application"));

/** Edit any field (the drawer, a board move). */
export const PATCH = writeRoute(ApplicationPatchBody, async ({ db, params, body }) => {
  found(await updateApplication(db, uuidParam(params, "application"), body), "application");
  return { ok: true };
});

/** Undo Apply (only a draft created from a job). */
export const DELETE = route({}, async ({ db, params }) =>
  found(await undoApplicationFromJob(db, uuidParam(params, "application"), new Date()), "application"),
);
