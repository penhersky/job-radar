import { createApplication, createApplicationFromJob, listApplications } from "@job-radar/db";
import { ApplicationsQuery, CreateApplicationBody } from "@/lib/api/contracts";
import { found, getRoute, kyivToday, reply, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(ApplicationsQuery, async ({ db, query }) => ({ items: await listApplications(db, query) }));

/**
 * `{ jobId }`: Inbox → Apply, a draft application for the job (the job leaves the inbox).
 * Otherwise a manual application for a job found elsewhere.
 */
export const POST = writeRoute(CreateApplicationBody, async ({ db, body }) => {
  if ("jobId" in body) {
    const now = new Date();
    return reply(201, found(await createApplicationFromJob(db, body.jobId, kyivToday(now), now), "job"));
  }
  return reply(201, await createApplication(db, body));
});
