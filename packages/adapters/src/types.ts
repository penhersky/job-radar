import type { AdapterType, RawJob } from "@job-radar/core";
import type { z } from "zod";
import type { HttpClient } from "./http/client";

export interface Logger {
  debug(obj: object | string, msg?: string): void;
  info(obj: object | string, msg?: string): void;
  warn(obj: object | string, msg?: string): void;
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {} };

/**
 * The slice of a Playwright page the browser adapter uses. Structural, so the main entry carries
 * no Playwright types and tests can fake it. Comes from `@job-radar/adapters/browser` (worker only).
 */
export interface BrowserPage {
  /** Resolves with the main response (null for same-document navigations). */
  goto(url: string, opts: { timeout: number; waitUntil: "domcontentloaded" | "load" }): Promise<{ status(): number } | null>;
  waitForSelector(selector: string, opts: { timeout: number; state: "attached" }): Promise<unknown>;
  /** Runs a script string in the page (strings keep DOM types out of this Node package). */
  evaluate(script: string): Promise<unknown>;
  content(): Promise<string>;
  url(): string;
  /** Closes the page and its browser context. */
  close(): Promise<void>;
}

export interface FetchContext {
  http: HttpClient;
  browser?: () => Promise<BrowserPage>;
  log: Logger;
  signal: AbortSignal;
  /** settings.profile → filters.titles.searchTerms (Workday etc.). */
  searchTerms: readonly string[];
  /** Safety cap; default 2000. */
  maxJobs: number;
}

/** docs/adapters.md → Adapter interface. */
export interface Adapter<C = unknown> {
  type: AdapterType;
  configSchema: z.ZodType<C>;
  /** Return ALL currently listed jobs for this source (or all matching searchTerms for huge boards). */
  fetchJobs(config: C, ctx: FetchContext): Promise<RawJob[]>;
}
