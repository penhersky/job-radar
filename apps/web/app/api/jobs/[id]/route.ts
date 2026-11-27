import { z } from "zod";
import { getJob } from "@job-radar/db";
import { found, getRoute, noQuery } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = getRoute(noQuery, async ({ db, params }) => {
  const id = z.uuid().safeParse(params.id);
  return found(id.success ? await getJob(db, id.data) : null, "job");
});
