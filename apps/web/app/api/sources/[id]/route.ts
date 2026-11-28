import { getSourceDetail, updateSource } from "@job-radar/db";
import { SourcePatchBody } from "@/lib/api/contracts";
import { found, getRoute, noQuery, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => found(await getSourceDetail(db, params.id ?? ""), "source"));

/** Enable/disable, mark manual (reason in notes), notes. */
export const PATCH = writeRoute(SourcePatchBody, async ({ db, params, body }) => {
  found(await updateSource(db, params.id ?? "", body), "source");
  return { ok: true };
});
