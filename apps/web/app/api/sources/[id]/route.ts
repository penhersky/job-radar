import { getSourceDetail } from "@job-radar/db";
import { found, getRoute, noQuery } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => found(await getSourceDetail(db, params.id ?? ""), "source"));
