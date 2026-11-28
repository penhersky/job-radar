import { ConfigEnvelope } from "@job-radar/config";
import { ModeQuery } from "@/lib/api/contracts";
import { importConfig } from "@/lib/server/config-import";
import { reply, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Validate (and with mode=save, store) an externally generated config. Auth: bearer CONFIG_API_TOKEN
 * (the external config tool) or the signed-in session (the UI's Paste config). Browser configs → 202 + taskId.
 */
export const POST = writeRoute(
  ConfigEnvelope,
  async ({ db, params, body, query }) => {
    const result = await importConfig(db, params.id ?? "", body, query.mode);
    return "taskId" in result && result.taskId ? reply(202, result) : result;
  },
  { query: ModeQuery, auth: "config" },
);
