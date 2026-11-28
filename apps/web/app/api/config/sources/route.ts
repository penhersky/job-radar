import { z } from "zod";
import { listSourcesOverview } from "@job-radar/db";
import { SOURCE_STATUSES } from "@/lib/api/contracts";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const list = <T extends z.ZodType>(item: T) => z.union([item, z.array(item)]).transform((v) => (Array.isArray(v) ? v : [v]));
const Query = z.object({ status: list(z.enum(SOURCE_STATUSES)).optional() }).strict();

/** What still needs a config (default: unconfigured, broken, suspect). */
export const GET = route({ query: Query, auth: "config" }, async ({ db, query }) => {
  const rows = await listSourcesOverview(db, { status: query.status ?? ["unconfigured", "broken", "suspect"] });
  return rows.map((s) => ({ id: s.id, ownerName: s.ownerName, url: s.url, status: s.status, adapter: s.adapter, lastError: s.lastError }));
});
