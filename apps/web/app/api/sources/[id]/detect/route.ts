import { detectSource } from "@job-radar/adapters";
import { getProfile, getSourceRef, saveSourceConfig } from "@job-radar/db";
import { ModeQuery, type DetectResponse } from "@/lib/api/contracts";
import { inlineContext, withBudget } from "@/lib/server/inline";
import { BadRequestError, found, route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Inline detection (static fetch, no worker). `mode=save` re-runs detection here and saves a verified
 * result with config_origin = detect; a config sent by the client is never trusted as "detected".
 */
export const POST = route({ query: ModeQuery }, async ({ db, params, query }): Promise<DetectResponse> => {
  const source = found(await getSourceRef(db, params.id ?? ""), "source");
  if (!source.url) throw new BadRequestError("this source has no URL to detect from");
  const ctx = inlineContext(await getProfile(db));
  const run = await withBudget((signal) =>
    detectSource(source.url!, { http: ctx.http, log: ctx.log, ownerName: source.ownerName, signal, maxJobs: ctx.maxJobs, searchTerms: ctx.searchTerms }),
  );
  if (run.timedOut) return { detection: null, verified: false, jobCount: 0, note: "detection took too long here", saved: false, timedOut: true };
  const r = run.value;
  const saved = query.mode === "save" && r.verified && r.detection !== null;
  if (saved) await saveSourceConfig(db, source.id, r.detection!.adapter, r.detection!.config, "detect");
  return { detection: r.detection, verified: r.verified, jobCount: r.jobCount ?? 0, note: r.note, saved };
});
