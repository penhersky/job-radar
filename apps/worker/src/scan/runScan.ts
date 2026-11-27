import {
  compileFilters,
  diffJobs,
  evaluateHealth,
  filterJob,
  normalizeJobs,
  validateExtraction,
  type NormalizedJob,
  type RawJob,
} from "@job-radar/core";
import {
  createHttpClient,
  detectSource,
  isSourceError,
  runAdapter,
  Semaphore,
  SourceError,
  type AdapterRegistry,
  type HttpClient,
  type Logger,
} from "@job-radar/adapters";
import {
  deleteRunSourceResultsBefore,
  finishRun,
  getProfile,
  insertNewJobs,
  insertRunSourceResults,
  listRunnableSources,
  listStoredJobsLite,
  listUnconfiguredSources,
  markJobsMissing,
  markJobsSeen,
  recordDetectionAttempt,
  reopenJobs,
  saveSourceConfig,
  startRun,
  updateSourceHealth,
  withScanLock,
  type Db,
  type NewJobRow,
  type RunCounters,
  type SourceRow,
} from "@job-radar/db";

export type ScanTrigger = "cron" | "ui" | "manual_gh" | "local";

export interface ScanOptions {
  trigger: ScanTrigger;
  taskId?: string;
  sourceIds?: string[];
  /** Never write to the DB (and never notify). */
  dryRun: boolean;
  notify: boolean;
  includeBroken: boolean;
}

export interface ScanDeps {
  db: Db;
  log: Logger;
  now?: () => Date;
  /** Defaults to a client built from settings.profile.fetch. */
  http?: HttpClient;
  registry?: AdapterRegistry;
  /** Per-source budget (docs/pipeline.md step 3). */
  sourceTimeoutMs?: number;
}

export interface SourceScanRow {
  source: string;
  adapter: string;
  ok: boolean;
  status: string;
  fetched: number;
  new: number;
  review: number;
  rejected: number;
  closed: number;
  ms: number;
  error?: string;
}

export interface ScanSummary {
  status: "ok" | "partial" | "failed" | "locked";
  runId: string | null;
  dryRun: boolean;
  counters: RunCounters;
  detected: { source: string; note: string; saved: boolean }[];
  sources: SourceScanRow[];
  error?: string;
}

const RETENTION_DAYS = 90;
/** Unconfigured sources whose detection failed are retried by scans after this many days. */
const DETECT_RETRY_DAYS = 7;
const DEFAULT_SOURCE_TIMEOUT_MS = 60_000;

const emptyCounters = (): RunCounters => ({
  sourcesTotal: 0,
  sourcesOk: 0,
  sourcesFailed: 0,
  jobsFetched: 0,
  jobsNew: 0,
  jobsNewMatching: 0,
  jobsClosed: 0,
});

/**
 * One scan run (docs/pipeline.md steps 0–7, 10, 12; notify is M2).
 * Real runs hold the advisory lock; a concurrent call returns `{ status: "locked" }`.
 */
export async function runScan(opts: ScanOptions, deps: ScanDeps): Promise<ScanSummary> {
  if (opts.dryRun) return scanUnlocked(opts, deps);
  const locked = await withScanLock(deps.db, () => scanUnlocked(opts, deps));
  if (!locked.acquired) {
    return { status: "locked", runId: null, dryRun: false, counters: emptyCounters(), detected: [], sources: [] };
  }
  return locked.value;
}

interface Fetched {
  source: SourceRow;
  ok: boolean;
  raw: RawJob[];
  jobs: NormalizedJob[];
  error?: string;
  ms: number;
}

async function scanUnlocked(opts: ScanOptions, deps: ScanDeps): Promise<ScanSummary> {
  const { db, log } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const write = !opts.dryRun;
  const counters = emptyCounters();

  // 0. settings + run row
  const profile = await getProfile(db);
  const filters = compileFilters(profile.filters);
  const http =
    deps.http ??
    createHttpClient({ timeoutMs: profile.fetch.timeoutMs, maxConcurrency: profile.fetch.concurrency });
  const runId = write ? await startRun(db, { trigger: opts.trigger, taskId: opts.taskId ?? null, now }) : null;
  const limit = new Semaphore(profile.fetch.concurrency);
  const fetchCtx = (signal: AbortSignal) => ({
    http,
    log,
    signal,
    searchTerms: profile.filters.titles.searchTerms,
    maxJobs: profile.fetch.maxJobsPerSource,
  });

  try {
    // 1. detection for unconfigured sources
    const detected: ScanSummary["detected"] = [];
    // Explicit --source always retries; otherwise a failed source is retried after DETECT_RETRY_DAYS.
    const unconfigured = await listUnconfiguredSources(db, opts.sourceIds, {
      notTriedSince: opts.sourceIds?.length ? undefined : new Date(now.getTime() - DETECT_RETRY_DAYS * 86_400_000),
    });
    await Promise.all(
      unconfigured.map((s) =>
        limit.run(async () => {
          const r = await detectSource(s.url!, {
            http,
            log,
            ownerName: s.ownerName,
            registry: deps.registry,
            signal: AbortSignal.timeout(deps.sourceTimeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS),
            maxJobs: profile.fetch.maxJobsPerSource,
            searchTerms: profile.filters.titles.searchTerms,
          });
          const saved = write && r.verified && r.detection !== null;
          if (saved) await saveSourceConfig(db, s.id, r.detection!.adapter, r.detection!.config, "detect");
          else if (write) await recordDetectionAttempt(db, s.id, r.note, now);
          detected.push({ source: s.id, note: r.note, saved });
          log.info({ source: s.id, detected: r.detection?.adapter ?? null, verified: r.verified, saved }, "detect");
        }),
      ),
    );

    // 2. runnable sources
    const sources = await listRunnableSources(db, {
      sourceIds: opts.sourceIds,
      includeBroken: opts.includeBroken,
      skipInterestLevels: profile.skipInterestLevels,
    });
    counters.sourcesTotal = sources.length;

    // 3–4. fetch + normalize + validate
    const fetched = await Promise.all(
      sources.map((source) =>
        limit.run(async (): Promise<Fetched> => {
          const started = performance.now();
          const ms = () => Math.round(performance.now() - started);
          try {
            const signal = AbortSignal.timeout(deps.sourceTimeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS);
            const raw = await runAdapter(source.adapter!, source.adapterConfig, fetchCtx(signal), deps.registry);
            const check = validateExtraction(raw, { mode: "scan", maxJobs: profile.fetch.maxJobsPerSource });
            if (!check.ok) throw new SourceError("parse", `extraction looks wrong: ${check.errors.join("; ")}`);
            const { jobs } = normalizeJobs(raw, {
              sourceId: source.id,
              adapter: source.adapter!,
              ownerName: source.ownerName,
              baseUrl: source.url ?? undefined,
            });
            return { source, ok: true, raw, jobs, ms: ms() };
          } catch (e) {
            const error = isSourceError(e) ? `${e.kind}: ${e.message}` : `error: ${(e as Error).message}`;
            return { source, ok: false, raw: [], jobs: [], error, ms: ms() };
          }
        }),
      ),
    );

    // 5. health
    const health = new Map(
      fetched.map((f) => [
        f.source.id,
        evaluateHealth(
          { consecutiveFailures: f.source.consecutiveFailures, lastJobCount: f.source.lastJobCount },
          { ok: f.ok, count: f.raw.length, error: f.error },
        ),
      ]),
    );
    const trusted = new Set([...health].filter(([, h]) => h.trusted).map(([id]) => id));

    // 6. diff against stored jobs of these sources
    const stored = await listStoredJobsLite(db, sources.map((s) => s.id));
    const diff = diffJobs(stored, fetched.flatMap((f) => f.jobs), trusted);

    // 7. rule filter on new jobs (rejects are not stored; re-evaluated next run)
    const bySource = new Map(sources.map((s) => [s.id, s]));
    const perSource = new Map<string, { new: number; review: number; rejected: number; closed: number }>();
    const tally = (id: string) => {
      let t = perSource.get(id);
      if (!t) perSource.set(id, (t = { new: 0, review: 0, rejected: 0, closed: 0 }));
      return t;
    };
    const newRows: NewJobRow[] = [];
    for (const job of diff.newJobs) {
      const out = filterJob(job, filters);
      if (out.result === "reject") {
        tally(job.sourceId).rejected++;
        continue;
      }
      newRows.push({
        job,
        companyId: bySource.get(job.sourceId)?.companyId ?? null,
        filter: out.result,
        filterReason: out.reasons.join("; "),
      });
    }
    const closedKeys = new Set(diff.closed.map((c) => c.key));
    for (const s of stored) if (closedKeys.has(s.key)) tally(s.sourceId).closed++;

    // 10. write
    let insertedKeys: string[] = newRows.map((r) => r.job.key);
    if (write) {
      insertedKeys = await insertNewJobs(db, newRows, now);
      await db.transaction(async (tx) => {
        await markJobsSeen(tx, diff.seen, now);
        await reopenJobs(tx, diff.reopened, now);
        await markJobsMissing(tx, diff.missing, now, false);
        await markJobsMissing(tx, diff.closed, now, true);
      });
      await db.transaction(async (tx) => {
        for (const f of fetched) {
          const h = health.get(f.source.id)!;
          await updateSourceHealth(
            tx,
            { id: f.source.id, status: h.status, consecutiveFailures: h.consecutiveFailures, lastError: h.lastError, ok: f.ok, jobCount: f.raw.length },
            now,
          );
        }
      });
    }
    const inserted = new Set(insertedKeys);
    for (const r of newRows) {
      if (!inserted.has(r.job.key)) continue;
      const t = tally(r.job.sourceId);
      t.new++;
      if (r.filter === "review") t.review++;
    }

    const rows: SourceScanRow[] = fetched.map((f) => {
      const t = tally(f.source.id);
      return {
        source: f.source.id,
        adapter: f.source.adapter ?? "",
        ok: f.ok,
        status: health.get(f.source.id)!.status,
        fetched: f.raw.length,
        new: t.new,
        review: t.review,
        rejected: t.rejected,
        closed: t.closed,
        ms: f.ms,
        error: f.error,
      };
    });
    for (const r of rows) log.info({ source: r.source, adapter: r.adapter, ok: r.ok, count: r.fetched, new: r.new, ms: r.ms, error: r.error }, "source");

    if (write) {
      await insertRunSourceResults(
        db,
        runId!,
        rows.map((r) => ({ sourceId: r.source, ok: r.ok, jobCount: r.fetched, newCount: r.new, durationMs: r.ms, error: r.error })),
      );
    }

    // 12. finish
    counters.sourcesOk = rows.filter((r) => r.ok).length;
    counters.sourcesFailed = rows.length - counters.sourcesOk;
    counters.jobsFetched = rows.reduce((n, r) => n + r.fetched, 0);
    counters.jobsNew = rows.reduce((n, r) => n + r.new, 0);
    counters.jobsNewMatching = counters.jobsNew - rows.reduce((n, r) => n + r.review, 0);
    counters.jobsClosed = diff.closed.length;
    const status = counters.sourcesFailed > 0 ? "partial" : "ok";
    if (write) {
      await finishRun(db, runId!, { status, counters, finishedAt: deps.now?.() ?? new Date() });
      const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
      await deleteRunSourceResultsBefore(db, cutoff);
    }
    log.info({ runId, status, ...counters, dryRun: opts.dryRun }, "scan finished");
    return { status, runId, dryRun: opts.dryRun, counters, detected, sources: rows };
  } catch (e) {
    const error = (e as Error).message;
    log.warn({ runId, err: error }, "scan failed");
    if (write && runId) {
      await finishRun(db, runId, { status: "failed", counters, error, finishedAt: new Date() }).catch(() => {});
    }
    throw e;
  }
}
