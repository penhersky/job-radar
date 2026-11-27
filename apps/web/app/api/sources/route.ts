import { listSourcesOverview } from "@job-radar/db";
import { SourcesQuery } from "@/lib/api/contracts";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(SourcesQuery, async ({ db, query }) => ({
  items: await listSourcesOverview(db, query),
}));
