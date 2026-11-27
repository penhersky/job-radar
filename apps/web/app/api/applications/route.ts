import { listApplications } from "@job-radar/db";
import { ApplicationsQuery } from "@/lib/api/contracts";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(ApplicationsQuery, async ({ db, query }) => ({ items: await listApplications(db, query) }));
