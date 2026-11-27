import { listRuns } from "@job-radar/db";
import { RunsQuery } from "@/lib/api/contracts";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(RunsQuery, async ({ db, query }) => ({ items: await listRuns(db, query) }));
