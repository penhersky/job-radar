import { listCompaniesOverview } from "@job-radar/db";
import { CompaniesQuery } from "@/lib/api/contracts";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(CompaniesQuery, async ({ db, query }) => ({
  items: await listCompaniesOverview(db, query),
}));
