import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import type { Adapter, FetchContext } from "../types";

export const WorkdayConfig = z.object({
  /** `https://{tenant}.wd{N}.myworkdayjobs.com` */
  origin: z.string().url(),
  tenant: z.string().min(1),
  site: z.string().min(1),
});
export type WorkdayConfig = z.infer<typeof WorkdayConfig>;

const WorkdayPosting = z.object({
  title: z.string(),
  externalPath: z.string(),
  locationsText: z.string().nullish(),
  postedOn: z.string().nullish(),
  remoteType: z.string().nullish(),
  bulletFields: z.array(z.string()).nullish(),
});
// `total` is only reported on the first page; later pages say 0 (confirmed 2026-11-29).
const WorkdayResponse = z.object({ total: z.number().nullish(), jobPostings: z.array(WorkdayPosting).nullish() });

/** Workday's page size; it rejects larger values. */
export const WORKDAY_PAGE = 20;

const origin = (c: WorkdayConfig) => c.origin.replace(/\/+$/, "");
export const workdayUrl = (c: WorkdayConfig) =>
  `${origin(c)}/wday/cxs/${encodeURIComponent(c.tenant)}/${encodeURIComponent(c.site)}/jobs`;

/** "2 Locations" says nothing about where; leave it empty rather than mislead the location filter. */
const MULTI_LOCATION = /^\d+\s+locations?$/i;

export function mapWorkday(body: unknown, config: WorkdayConfig): { total: number | undefined; jobs: RawJob[] } {
  const parsed = parseOrThrow(WorkdayResponse, body, "Workday response");
  const jobs = (parsed.jobPostings ?? []).map(
    (p): RawJob => ({
      externalId: p.externalPath,
      title: p.title,
      // No locale segment needed: {origin}/{site}{externalPath} serves the job page (checked 2026-11-29).
      url: `${origin(config)}/${config.site}${p.externalPath}`,
      location: p.locationsText && !MULTI_LOCATION.test(p.locationsText) ? p.locationsText : undefined,
      workplaceHint: p.remoteType ?? undefined,
      // postedOn is relative text ("Posted 3 Days Ago"): no posted date.
    }),
  );
  return { total: parsed.total ?? undefined, jobs };
}

async function search(config: WorkdayConfig, term: string, ctx: FetchContext, into: Map<string, RawJob>): Promise<void> {
  let total: number | undefined;
  for (let offset = 0; into.size < ctx.maxJobs; offset += WORKDAY_PAGE) {
    const body = await ctx.http.postJson(
      workdayUrl(config),
      { appliedFacets: {}, limit: WORKDAY_PAGE, offset, searchText: term },
      { signal: ctx.signal },
    );
    const page = mapWorkday(body, config);
    if (offset === 0) total = page.total;
    for (const j of page.jobs) if (!into.has(j.externalId!)) into.set(j.externalId!, j);
    if (page.jobs.length < WORKDAY_PAGE) return;
    if (total !== undefined && offset + WORKDAY_PAGE >= total) return;
  }
}

/**
 * Large employers list thousands of jobs, so search once per `searchTerms` entry (all jobs when there
 * are none), page up to `maxJobs` and dedupe by `externalPath` (docs/adapters.md → workday).
 */
export const workday: Adapter<WorkdayConfig> = {
  type: "workday",
  configSchema: WorkdayConfig,
  async fetchJobs(config, ctx) {
    const jobs = new Map<string, RawJob>();
    const terms = ctx.searchTerms.length ? ctx.searchTerms : [""];
    for (const term of terms) {
      if (jobs.size >= ctx.maxJobs) break;
      await search(config, term, ctx, jobs);
    }
    return [...jobs.values()].slice(0, ctx.maxJobs);
  },
};
