import "server-only";
import { proposeConfig } from "@job-radar/adapters";
import type { ConfigEnvelope } from "@job-radar/config";
import type { AdapterType } from "@job-radar/core";
import { getProfile, getSourceRef, saveSourceConfig, type Db } from "@job-radar/db";
import type { ConfigImportResponse } from "@/lib/api/contracts";
import { inlineContext, withBudget } from "./inline";
import { NotFoundError } from "./route";
import { startTask } from "./tasks";

export type ImportMode = "validate" | "save";

/**
 * One config import (docs/adapters.md → External config import): proposeConfig → with `save`, store a
 * passing proposal as config_origin = external. Browser configs can't be tested here: `save` starts a
 * `test_source` task with `saveOnPass` and returns its id.
 */
export async function importConfig(
  db: Db,
  sourceId: string,
  envelope: Pick<ConfigEnvelope, "adapter" | "config" | "notes">,
  mode: ImportMode,
  budgetMs?: number,
): Promise<ConfigImportResponse> {
  const source = await getSourceRef(db, sourceId);
  if (!source) throw new NotFoundError("source");
  const { filters, ...ctx } = inlineContext(await getProfile(db));
  const adapter = envelope.adapter as AdapterType;
  const run = await withBudget(
    (signal) =>
      proposeConfig(
        { source: { id: source.id, url: source.url, ownerName: source.ownerName }, adapter, config: envelope.config },
        { ...ctx, signal, filters },
      ),
    budgetMs,
  );
  if (run.timedOut) return { timedOut: true };
  const proposal = run.value;

  if (mode === "save" && proposal.needsWorkerTest) {
    const { task } = await startTask(db, "test_source", {
      sourceId: source.id,
      adapter,
      config: envelope.config,
      ...(envelope.notes ? { notes: envelope.notes } : {}),
      saveOnPass: true,
    });
    return { ...proposal, saved: false, taskId: task.id };
  }
  if (mode === "save" && proposal.ok === true) {
    await saveSourceConfig(db, source.id, adapter, proposal.config, "external", envelope.notes);
    return { ...proposal, saved: true };
  }
  return { ...proposal, saved: false };
}
