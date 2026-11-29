import type { AdapterType, RawJob } from "@job-radar/core";
import { ashby } from "./ats/ashby";
import { greenhouse } from "./ats/greenhouse";
import { lever } from "./ats/lever";
import { recruitee } from "./ats/recruitee";
import { rippling } from "./ats/rippling";
import { smartrecruiters } from "./ats/smartrecruiters";
import { workable } from "./ats/workable";
import { workday } from "./ats/workday";
import { SourceError } from "./errors";
import { html } from "./generic/html";
import { json } from "./generic/json";
import type { Adapter, FetchContext } from "./types";

/** Non-browser adapters. The browser adapter registers itself from @job-radar/adapters/browser (worker only). */
const ADAPTERS: Partial<Record<AdapterType, Adapter<never>>> = {
  ashby: ashby as Adapter<never>,
  lever: lever as Adapter<never>,
  greenhouse: greenhouse as Adapter<never>,
  workable: workable as Adapter<never>,
  workday: workday as Adapter<never>,
  smartrecruiters: smartrecruiters as Adapter<never>,
  recruitee: recruitee as Adapter<never>,
  rippling: rippling as Adapter<never>,
  json: json as Adapter<never>,
  html: html as Adapter<never>,
};

export type AdapterRegistry = Partial<Record<AdapterType, Adapter<never>>>;

export const defaultRegistry: AdapterRegistry = ADAPTERS;

export function getAdapter(type: AdapterType, registry: AdapterRegistry = ADAPTERS): Adapter<unknown> | undefined {
  return registry[type] as Adapter<unknown> | undefined;
}

export function listAdapterTypes(registry: AdapterRegistry = ADAPTERS): AdapterType[] {
  return Object.keys(registry) as AdapterType[];
}

/**
 * Validate a stored config with the adapter's schema and run it.
 * Unknown adapter or invalid config → SourceError("schema"). Output is capped at ctx.maxJobs.
 */
export async function runAdapter(
  type: AdapterType,
  rawConfig: unknown,
  ctx: FetchContext,
  registry: AdapterRegistry = ADAPTERS,
): Promise<RawJob[]> {
  const adapter = getAdapter(type, registry);
  if (!adapter) throw new SourceError("schema", `no adapter registered for "${type}" yet`);
  const parsed = adapter.configSchema.safeParse(rawConfig);
  if (!parsed.success) {
    throw new SourceError("schema", `invalid ${type} config: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const jobs = await adapter.fetchJobs(parsed.data, ctx);
  return jobs.slice(0, ctx.maxJobs);
}
