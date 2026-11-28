import { createCompany, listCompaniesOverview } from "@job-radar/db";
import { CompaniesQuery, CreateCompanyBody } from "@/lib/api/contracts";
import { getRoute, reply, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(CompaniesQuery, async ({ db, query }) => ({
  items: await listCompaniesOverview(db, query),
}));

/** Add company: the company and its main source (detection runs next, from the dialog). */
export const POST = writeRoute(CreateCompanyBody, async ({ db, body }) => reply(201, await createCompany(db, body)));
