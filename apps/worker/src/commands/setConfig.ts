import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { compileFilters, type AdapterType } from "@job-radar/core";
import { createHttpClient, proposeConfig } from "@job-radar/adapters";
import { parsePastedConfig } from "@job-radar/config";
import { getProfile, getSourceRef, saveSourceConfig } from "@job-radar/db";
import { sourceBudgetMs, withBrowserPool, workerRegistry } from "../browser";
import { withWorker } from "../context";
import { formatTable } from "../table";

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } finally {
    rl.close();
  }
}

/**
 * `sources:set-config <id> --file cfg.json [--yes]`: import an externally generated config envelope
 * through proposeConfig, print the preview, then save it (config_origin = external) on y / --yes.
 */
export async function setConfigCommand(id: string, o: { file: string; yes: boolean }): Promise<number> {
  const parsed = parsePastedConfig(await readFile(o.file, "utf8"));
  if (!parsed.ok) {
    console.error(`invalid envelope in ${o.file}:`);
    for (const e of parsed.errors) console.error(`  ${e.path || "(root)"}: ${e.message}`);
    return 1;
  }
  const { envelope } = parsed;

  return withWorker(async ({ db, log }) => {
    const source = await getSourceRef(db, id);
    if (!source) throw new Error(`unknown source: ${id}`);
    const profile = await getProfile(db);
    const adapter = envelope.adapter as AdapterType;
    // Local run: browser configs are rendered right here (needs Chromium installed).
    const proposal = await withBrowserPool(log, (pool) =>
      proposeConfig(
        { source: { id: source.id, url: source.url, ownerName: source.ownerName }, adapter, config: envelope.config },
        {
          http: createHttpClient({ timeoutMs: profile.fetch.timeoutMs }),
          browser: () => pool.newPage(),
          log,
          signal: AbortSignal.timeout(sourceBudgetMs(adapter)),
          searchTerms: profile.filters.titles.searchTerms,
          maxJobs: profile.fetch.maxJobsPerSource,
          registry: workerRegistry,
          filters: compileFilters(profile.filters),
        },
      ),
    );
    if (proposal.preview.length) {
      console.log(formatTable(proposal.preview.map((j) => ({ filter: j.filter ?? "", title: j.title, location: j.location ?? "", workplace: j.workplace })), ["filter", "title", "location", "workplace"], 60));
    }
    const m = proposal.matching;
    console.log(
      `\n${source.id} (${envelope.adapter}): ${proposal.count} jobs` +
        (m ? ` · pass ${m.pass} · review ${m.review} · reject ${m.reject}` : "") +
        ` · ${proposal.ok ? "valid" : "REJECTED"}`,
    );
    if (!proposal.ok) {
      for (const e of proposal.errors) console.error(`  ${e.path || "(config)"}: ${e.message}`);
      return 1;
    }
    if (!o.yes && !(await confirm(`Save this config for ${source.id}? [y/N] `))) {
      console.log("not saved");
      return 0;
    }
    await saveSourceConfig(db, source.id, envelope.adapter as AdapterType, proposal.config, "external", envelope.notes);
    console.log(`saved: ${source.id} → ${envelope.adapter} (config_origin = external)`);
    return 0;
  });
}
