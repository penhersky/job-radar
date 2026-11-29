import { z } from "zod";
import { CandidateSchema, ProfileSchema } from "@job-radar/config";
import { saveSetting } from "@job-radar/db";
import { NotFoundError, reply, writeRoute, zodIssues } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const SCHEMAS = { profile: ProfileSchema, candidate: CandidateSchema } as const;

/**
 * Save `profile` (filters, scoring, notify) or `candidate` (markdown). The whole value is replaced.
 * An invalid value → 400 with issue paths (e.g. `filters.titles.include.2: invalid regex: …`).
 * The next scan reads the new profile.
 */
export const PUT = writeRoute(z.unknown(), async ({ db, params, body }) => {
  const key = params.key;
  if (key !== "profile" && key !== "candidate") throw new NotFoundError(`setting "${key}"`);
  const parsed = SCHEMAS[key].safeParse(body);
  if (!parsed.success) return reply(400, { error: "invalid body", issues: zodIssues(parsed.error) });
  const { updatedAt } = await saveSetting(db, key, parsed.data);
  return { ok: true, updatedAt };
});
