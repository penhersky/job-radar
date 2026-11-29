import { defaultRegistry, type AdapterRegistry, type Logger } from "@job-radar/adapters";
import { createBrowserPool, withBrowser, type BrowserPool } from "@job-radar/adapters/browser";

/** Every adapter, the browser one included (the worker is the only place that has Chromium). */
export const workerRegistry: AdapterRegistry = withBrowser(defaultRegistry);

/** Per-source budgets (docs/pipeline.md step 3). */
export const SOURCE_BUDGET_MS = 60_000;
export const BROWSER_SOURCE_BUDGET_MS = 120_000;

export const sourceBudgetMs = (adapter: string | null | undefined, override?: number) =>
  override ?? (adapter === "browser" ? BROWSER_SOURCE_BUDGET_MS : SOURCE_BUDGET_MS);

/**
 * Run `fn` with a browser pool and always close it. Chromium launches only when a browser source
 * asks for a page, so this costs nothing for runs without one.
 */
export async function withBrowserPool<T>(log: Logger, fn: (pool: BrowserPool) => Promise<T>): Promise<T> {
  const pool = createBrowserPool({ log });
  try {
    return await fn(pool);
  } finally {
    await pool.close();
  }
}
