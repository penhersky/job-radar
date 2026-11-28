import { getJob, updateJob } from "@job-radar/db";
import { JobPatchBody } from "@/lib/api/contracts";
import { found, getRoute, noQuery, uuidParam, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => found(await getJob(db, uuidParam(params, "job")), "job"));

/** Triage and notes. */
export const PATCH = writeRoute(JobPatchBody, async ({ db, params, body }) => {
  found(await updateJob(db, uuidParam(params, "job"), body, new Date()), "job");
  return { ok: true };
});
