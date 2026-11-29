import {
  filterJob,
  normalizeJobs,
  validateExtraction,
  type AdapterType,
  type CompiledFilters,
  type ExtractionValidation,
} from "@job-radar/core";
import { isSourceError } from "./errors";
import { BrowserConfig } from "./generic/browserConfig";
import { getAdapter, type AdapterRegistry } from "./registry";
import { checkConfigSafety, type ConfigIssue } from "./safety";
import type { FetchContext } from "./types";

export interface ProposalSource {
  id: string;
  url: string | null;
  ownerName: string;
}

export interface ProposalPreviewJob {
  title: string;
  url: string;
  location: string | null;
  workplace: string;
  /** With `filters`: the rule-filter outcome. */
  filter?: "pass" | "review" | "reject";
  reasons?: string[];
}

export interface Proposal {
  /** true = schema, safety and test run passed; false = rejected; null = needs a worker test (browser). */
  ok: boolean | null;
  errors: ConfigIssue[];
  adapter: AdapterType;
  /** Parsed config, with defaults applied (the input when the schema fails). */
  config: unknown;
  preview: ProposalPreviewJob[];
  count: number;
  validation: ExtractionValidation | null;
  /** With `filters`: how the fetched jobs fare against the rule filter. */
  matching?: { pass: number; review: number; reject: number };
  needsWorkerTest?: boolean;
}

export interface ProposeInput {
  source: ProposalSource;
  adapter: AdapterType;
  config: unknown;
}

export interface ProposeContext extends FetchContext {
  /** Must contain `browser` (withBrowser) for browser configs to run here instead of `needsWorkerTest`. */
  registry?: AdapterRegistry;
  filters?: CompiledFilters;
  previewSize?: number;
}

/**
 * Validate → safety check → test run → preview (docs/adapters.md → proposeConfig). Never writes.
 * Callers save only a proposal with `ok === true`.
 */
export async function proposeConfig(input: ProposeInput, ctx: ProposeContext): Promise<Proposal> {
  const base = { adapter: input.adapter, config: input.config, preview: [], count: 0, validation: null };
  const fail = (errors: ConfigIssue[], extra: Partial<Proposal> = {}): Proposal => ({ ...base, ok: false, errors, ...extra });

  // 1. safety on the raw input first: a foreign host or credential header is rejected before anything else.
  const rawSafety = checkConfigSafety(input.adapter, input.config, input.source.url);
  if (rawSafety.length) return fail(rawSafety);
  // 2. schema (the browser schema is in the main entry, so the web app gets path errors right away)
  const adapter = getAdapter(input.adapter, ctx.registry);
  const schema = adapter?.configSchema ?? (input.adapter === "browser" ? BrowserConfig : undefined);
  if (!schema) return fail([{ path: "adapter", message: `no "${input.adapter}" adapter yet` }]);
  const parsed = schema.safeParse(input.config);
  if (!parsed.success) {
    return fail(parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  }
  const config = parsed.data;

  // 3. safety again on the parsed config (defaults included)
  const safety = checkConfigSafety(input.adapter, config, input.source.url);
  if (safety.length) return fail(safety, { config });

  // A browser config needs Chromium: only the worker (browser registry + ctx.browser) runs it.
  if (!adapter || (input.adapter === "browser" && !ctx.browser)) {
    return { ...base, config, ok: null, errors: [], needsWorkerTest: true };
  }

  // 4. test run
  let raw;
  try {
    raw = (await adapter.fetchJobs(config, ctx)).slice(0, ctx.maxJobs);
  } catch (e) {
    const message = isSourceError(e) ? `${e.kind}: ${e.message}` : `error: ${(e as Error).message}`;
    return fail([{ path: "", message: `test run failed: ${message}` }], { config });
  }
  const { jobs } = normalizeJobs(raw, {
    sourceId: input.source.id,
    adapter: input.adapter,
    ownerName: input.source.ownerName,
    baseUrl: input.source.url ?? undefined,
  });
  const validation = validateExtraction(raw, { mode: "setup", maxJobs: ctx.maxJobs });

  const outcomes = ctx.filters ? jobs.map((j) => filterJob(j, ctx.filters!)) : null;
  const matching = outcomes
    ? {
        pass: outcomes.filter((o) => o.result === "pass").length,
        review: outcomes.filter((o) => o.result === "review").length,
        reject: outcomes.filter((o) => o.result === "reject").length,
      }
    : undefined;

  const size = ctx.previewSize ?? 20;
  const preview: ProposalPreviewJob[] = jobs.slice(0, size).map((j, i) => ({
    title: j.title,
    url: j.url,
    location: j.location ?? null,
    workplace: j.workplace,
    ...(outcomes ? { filter: outcomes[i]!.result, reasons: outcomes[i]!.reasons } : {}),
  }));

  return {
    ok: validation.ok,
    errors: validation.ok ? [] : validation.errors.map((message) => ({ path: "", message })),
    adapter: input.adapter,
    config,
    preview,
    count: raw.length,
    validation,
    matching,
  };
}
