import { createApplicationFromJob, listApplications } from "@job-radar/db";
import { ApplicationsQuery, CreateApplicationBody } from "@/lib/api/contracts";
import { found, getRoute, kyivToday, reply, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(ApplicationsQuery, async ({ db, query }) => ({ items: await listApplications(db, query) }));

/** Inbox → Apply: a draft application for the job; the job leaves the inbox. */
export const POST = writeRoute(CreateApplicationBody, async ({ db, body }) => {
  const now = new Date();
  return reply(201, found(await createApplicationFromJob(db, body.jobId, kyivToday(now), now), "job"));
});
