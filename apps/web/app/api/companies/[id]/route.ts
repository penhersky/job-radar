import { getCompanyDetail, updateCompany } from "@job-radar/db";
import { CompanyPatchBody } from "@/lib/api/contracts";
import { found, getRoute, noQuery, uuidParam, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => found(await getCompanyDetail(db, uuidParam(params, "company")), "company"));

/** Edit fields, archive. A new career URL resets the main source. */
export const PATCH = writeRoute(CompanyPatchBody, async ({ db, params, body }) => {
  found(await updateCompany(db, uuidParam(params, "company"), body), "company");
  return { ok: true };
});
