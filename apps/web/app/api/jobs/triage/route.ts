import { setTriage } from "@job-radar/db";
import { BulkTriageBody } from "@/lib/api/contracts";
import { writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

/** Bulk triage from the Jobs table. */
export const POST = writeRoute(BulkTriageBody, async ({ db, body }) => ({
  updated: await setTriage(db, body.ids, body.triage, new Date()),
}));
