import { proposeConfig } from "@job-radar/adapters";
import { getProfile, getSourceRef } from "@job-radar/db";
import type { TestSourceResponse } from "@/lib/api/contracts";
import { inlineContext, withBudget } from "@/lib/server/inline";
import { BadRequestError, found, route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Run the source's current config and preview the result (first 20 jobs with filter outcomes).
 * Nothing is saved. Browser configs answer `needsWorkerTest` (the UI starts a test_source task).
 */
export const POST = route({}, async ({ db, params }): Promise<TestSourceResponse> => {
  const source = found(await getSourceRef(db, params.id ?? ""), "source");
  if (!source.adapter) throw new BadRequestError("this source has no adapter config yet; run Detect or paste a config");
  const { filters, ...ctx } = inlineContext(await getProfile(db));
  const run = await withBudget((signal) =>
    proposeConfig(
      { source: { id: source.id, url: source.url, ownerName: source.ownerName }, adapter: source.adapter!, config: source.adapterConfig },
      { ...ctx, signal, filters },
    ),
  );
  return run.timedOut ? { timedOut: true } : run.value;
});
