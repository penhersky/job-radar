// Separate entry point `@job-radar/adapters/browser` (worker only): the Playwright browser pool and
// the `browser` adapter. apps/web must never import this (enforced by @job-radar/eslint-config).
import type { Adapter } from "../types";
import type { AdapterRegistry } from "../registry";
import { browser } from "./adapter";

export { browser, SCROLL_SCRIPT } from "./adapter";
export { createBrowserPool, type BrowserPool, type BrowserPoolOptions } from "./pool";

/** The registry plus the browser adapter (docs/adapters.md → Adapter registry). */
export function withBrowser(registry: AdapterRegistry): AdapterRegistry {
  return { ...registry, browser: browser as Adapter<never> };
}
