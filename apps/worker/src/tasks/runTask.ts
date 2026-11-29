import { compileFilters } from "@job-radar/core";
import { createHttpClient, detectSource, proposeConfig, type AdapterRegistry, type HttpClient, type Logger } from "@job-radar/adapters";
import { AdapterTypeSchema } from "@job-radar/config";
import { getProfile, getSourceRef, saveSourceConfig, type Db, type WorkerTask } from "@job-radar/db";
import type { Notifier } from "@job-radar/notify";
import { z } from "zod";
import { SOURCE_BUDGET_MS, sourceBudgetMs, withBrowserPool, workerRegistry } from "../browser";
import { runScan } from "../scan/runScan";

export interface TaskOutcome {
  status: "succeeded" | "failed" | "cancelled";
  result?: unknown;
  error?: string;
}

export interface TaskDeps {
  db: Db;
  log: Logger;
  notifier?: Notifier;
  appUrl?: string;
  http?: HttpClient;
  registry?: AdapterRegistry;
  now?: () => Date;
}

const ScanPayload = z.object({ sourceIds: z.array(z.string()).optional() }).passthrough();
const DetectPayload = z.object({ sourceId: z.string().min(1) }).passthrough();
const TestPayload = z
  .object({
    sourceId: z.string().min(1),
    adapter: AdapterTypeSchema.optional(),
    config: z.unknown().optional(),
    notes: z.string().max(500).optional(),
    saveOnPass: z.boolean().optional(),
  })
  .passthrough();

/** Run one worker_tasks row (`pnpm worker task <id>`). The caller marks it running and finished. */
export async function runTask(task: Pick<WorkerTask, "id" | "type" | "payload">, deps: TaskDeps): Promise<TaskOutcome> {
  const { db, log } = deps;
  switch (task.type) {
    case "scan": {
      const p = ScanPayload.parse(task.payload ?? {});
      const summary = await runScan(
        { trigger: "ui", taskId: task.id, sourceIds: p.sourceIds, dryRun: false, notify: true, includeBroken: false },
        { db, log, notifier: deps.notifier, appUrl: deps.appUrl, http: deps.http, registry: deps.registry, now: deps.now },
      );
      if (summary.status === "locked") return { status: "cancelled", error: "scan already running" };
      return { status: "succeeded", result: { runId: summary.runId, status: summary.status, counters: summary.counters } };
    }

    case "detect": {
      const p = DetectPayload.parse(task.payload);
      const source = await getSourceRef(db, p.sourceId);
      if (!source) return { status: "failed", error: `unknown source: ${p.sourceId}` };
      if (!source.url) return { status: "failed", error: `source ${p.sourceId} has no URL` };
      const profile = await getProfile(db);
      const r = await detectSource(source.url, {
        http: deps.http ?? createHttpClient({ timeoutMs: profile.fetch.timeoutMs }),
        log,
        ownerName: source.ownerName,
        registry: deps.registry,
        signal: AbortSignal.timeout(SOURCE_BUDGET_MS),
        maxJobs: profile.fetch.maxJobsPerSource,
        searchTerms: profile.filters.titles.searchTerms,
      });
      const saved = r.verified && r.detection !== null;
      if (saved) await saveSourceConfig(db, source.id, r.detection!.adapter, r.detection!.config, "detect");
      log.info({ source: source.id, detected: r.detection?.adapter ?? null, verified: r.verified, saved }, "detect");
      return { status: "succeeded", result: { detection: r.detection, verified: r.verified, jobCount: r.jobCount ?? 0, note: r.note, saved } };
    }

    case "test_source": {
      const p = TestPayload.parse(task.payload);
      const source = await getSourceRef(db, p.sourceId);
      if (!source) return { status: "failed", error: `unknown source: ${p.sourceId}` };
      const adapter = p.adapter ?? source.adapter;
      if (!adapter) return { status: "failed", error: `source ${p.sourceId} has no adapter config to test` };
      const config = p.config !== undefined ? p.config : source.adapterConfig;
      const profile = await getProfile(db);
      // Browser configs (also imported ones with saveOnPass) are rendered here, in the worker.
      const proposal = await withBrowserPool(log, (pool) =>
        proposeConfig(
          { source: { id: source.id, url: source.url, ownerName: source.ownerName }, adapter, config },
          {
            http: deps.http ?? createHttpClient({ timeoutMs: profile.fetch.timeoutMs }),
            browser: () => pool.newPage(),
            log,
            signal: AbortSignal.timeout(sourceBudgetMs(adapter)),
            searchTerms: profile.filters.titles.searchTerms,
            maxJobs: profile.fetch.maxJobsPerSource,
            registry: deps.registry ?? workerRegistry,
            filters: compileFilters(profile.filters),
          },
        ),
      );
      if (proposal.needsWorkerTest) {
        return { status: "failed", result: proposal, error: `no "${adapter}" adapter in the worker registry` };
      }
      log.info({ source: source.id, adapter, ok: proposal.ok, count: proposal.count }, "test");
      const saved = p.saveOnPass === true && proposal.ok === true;
      if (saved) await saveSourceConfig(db, source.id, adapter, proposal.config, "external", p.notes);
      return { status: "succeeded", result: { ...proposal, saved } };
    }

    default:
      return { status: "failed", error: `task type "${task.type}" isn't supported yet` };
  }
}
