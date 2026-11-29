import { compileFilters, filterJob, normalizeJobs, validateExtraction } from "@job-radar/core";
import { createHttpClient, detectSource, runAdapter, Semaphore } from "@job-radar/adapters";
import { getProfile, getSourceRef, listUnconfiguredSources, recordDetectionAttempt, saveSourceConfig, type SourceRow } from "@job-radar/db";
import { sourceBudgetMs, withBrowserPool, workerRegistry } from "../browser";
import { withWorker } from "../context";
import { formatTable } from "../table";

/** `sources:detect [--source <id>] [--write]` */
export async function sourcesDetectCommand(o: { source?: string; write: boolean }): Promise<number> {
  return withWorker(async ({ db, log }) => {
    let targets: SourceRow[];
    if (o.source) {
      const one = await getSourceRef(db, o.source);
      if (!one) throw new Error(`unknown source: ${o.source}`);
      if (!one.url) throw new Error(`source ${o.source} has no URL`);
      targets = [one];
    } else {
      targets = await listUnconfiguredSources(db);
    }
    if (targets.length === 0) {
      console.log("no unconfigured sources with a URL");
      return 0;
    }

    const http = createHttpClient();
    const limit = new Semaphore(4);
    const rows = await Promise.all(
      targets.map((s) =>
        limit.run(async () => {
          const r = await detectSource(s.url!, { http, log, ownerName: s.ownerName, signal: AbortSignal.timeout(90_000) });
          const saved = o.write && r.verified && r.detection !== null;
          if (saved) await saveSourceConfig(db, s.id, r.detection!.adapter, r.detection!.config, "detect");
          else if (o.write) await recordDetectionAttempt(db, s.id, r.note, new Date());
          return {
            source: s.id,
            url: s.url,
            detected: r.detection?.adapter ?? "",
            config: r.detection ? JSON.stringify(r.detection.config) : "",
            verified: r.verified ? `yes (${r.jobCount})` : "no",
            saved: saved ? "yes" : "",
            note: r.note,
          };
        }),
      ),
    );
    rows.sort((a, b) => a.source.localeCompare(b.source));
    console.log(formatTable(rows, ["source", "url", "detected", "config", "verified", "saved", "note"], 70));

    const verified = rows.filter((r) => r.verified.startsWith("yes")).length;
    console.log(`\n${verified} of ${rows.length} detected and verified (${Math.round((100 * verified) / rows.length)}%)${o.write ? "" : " — run with --write to save"}`);
    const rest = rows.filter((r) => !r.verified.startsWith("yes"));
    if (rest.length) console.log(`Not configured (M4 adapters / config import): ${rest.map((r) => r.source).join(", ")}`);
    return 0;
  });
}

/** `sources:test <id>`: run the current config, print jobs with filter results. No writes. */
export async function sourcesTestCommand(id: string): Promise<number> {
  return withWorker(async ({ db, log }) => {
    const source = await getSourceRef(db, id);
    if (!source) throw new Error(`unknown source: ${id}`);
    if (!source.adapter) throw new Error(`source ${id} has no adapter yet (status ${source.status}); try sources:detect --source ${id}`);
    const profile = await getProfile(db);
    const filters = compileFilters(profile.filters);
    const started = performance.now();
    const raw = await withBrowserPool(log, (pool) =>
      runAdapter(
        source.adapter!,
        source.adapterConfig,
        {
          http: createHttpClient({ timeoutMs: profile.fetch.timeoutMs }),
          browser: () => pool.newPage(),
          log,
          signal: AbortSignal.timeout(sourceBudgetMs(source.adapter)),
          searchTerms: profile.filters.titles.searchTerms,
          maxJobs: profile.fetch.maxJobsPerSource,
        },
        workerRegistry,
      ),
    );
    const ms = Math.round(performance.now() - started);
    const { jobs, dropped } = normalizeJobs(raw, { sourceId: source.id, adapter: source.adapter, ownerName: source.ownerName, baseUrl: source.url ?? undefined });
    const rows = jobs.map((j) => {
      const f = filterJob(j, filters);
      return { filter: f.result, title: j.title, location: j.location ?? "", workplace: j.workplace, reason: f.reasons.at(-1) ?? "" };
    });
    const order = { pass: 0, review: 1, reject: 2 } as const;
    rows.sort((a, b) => order[a.filter] - order[b.filter] || a.title.localeCompare(b.title));
    console.log(formatTable(rows, ["filter", "title", "location", "workplace", "reason"], 55));

    const v = validateExtraction(raw, { mode: "scan", maxJobs: profile.fetch.maxJobsPerSource });
    const count = (r: string) => rows.filter((x) => x.filter === r).length;
    console.log(
      `\n${source.id} (${source.adapter}): ${raw.length} jobs in ${ms} ms · pass ${count("pass")} · review ${count("review")} · reject ${count("reject")}` +
        (dropped.length ? ` · dropped ${dropped.length}` : "") +
        ` · validation ${v.ok ? "ok" : v.errors.join("; ")}`,
    );
    return 0;
  });
}
