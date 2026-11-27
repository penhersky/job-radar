import { listJobs } from "@job-radar/db";
import { JobsQuery } from "@/lib/api/contracts";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(JobsQuery, async ({ db, query }) => listJobs(db, query));
