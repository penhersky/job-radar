import type { AdapterType, RawJob } from "@job-radar/core";
import type { z } from "zod";
import type { HttpClient } from "./http/client";

export interface Logger {
  debug(obj: object | string, msg?: string): void;
  info(obj: object | string, msg?: string): void;
  warn(obj: object | string, msg?: string): void;
}

export const silentLogger: Logger = { debug() {}, info() {}, warn() {} };

/** Playwright page handle (M4; only the browser adapter uses it). */
export type BrowserPage = unknown;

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
