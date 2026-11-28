import "server-only";
import { createHttpClient, silentLogger, type HttpClient } from "@job-radar/adapters";
import { compileFilters, type CompiledFilters } from "@job-radar/core";
import type { Profile } from "@job-radar/config";

/**
 * Budget for detection / test runs inside a route handler. Netlify's synchronous functions stop at
 * 10 s by default, so the default stays under that; raise INLINE_TIMEOUT_MS (≤ 25 s) together with
 * the site's function timeout.
 */
export function inlineBudgetMs(): number {
  const v = Number(process.env.INLINE_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? Math.min(Math.max(v, 3000), 25_000) : 9000;
}

export type Budgeted<T> = { timedOut: false; value: T } | { timedOut: true };

/** Run `fn` with an abort signal; give up (and abort) when the budget runs out. */
export async function withBudget<T>(fn: (signal: AbortSignal) => Promise<T>, ms = inlineBudgetMs()): Promise<Budgeted<T>> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => {
      ctrl.abort(new Error("inline budget exceeded"));
      resolve({ timedOut: true });
    }, ms);
  });
  try {
    return await Promise.race([fn(ctrl.signal).then((value) => ({ timedOut: false as const, value })), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface InlineContext {
  http: HttpClient;
  log: typeof silentLogger;
  searchTerms: readonly string[];
  maxJobs: number;
  filters: CompiledFilters;
}

/** Polite HTTP client (≤ 4 in flight, 1 per host, retries) with a per-request timeout inside the budget. */
export function inlineContext(profile: Profile): InlineContext {
  return {
    http: createHttpClient({ timeoutMs: Math.min(profile.fetch.timeoutMs, inlineBudgetMs()), retries: 1, maxConcurrency: profile.fetch.concurrency }),
    log: silentLogger,
    searchTerms: profile.filters.titles.searchTerms,
    maxJobs: profile.fetch.maxJobsPerSource,
    filters: compileFilters(profile.filters),
  };
}
