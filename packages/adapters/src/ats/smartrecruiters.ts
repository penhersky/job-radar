import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import type { Adapter, FetchContext } from "../types";

export const SmartRecruitersConfig = z.object({
  companyId: z.string().min(1),
});
export type SmartRecruitersConfig = z.infer<typeof SmartRecruitersConfig>;

const Label = z.object({ label: z.string().nullish() }).nullish();
const SmartRecruitersPosting = z.object({
  id: z.string(),
  name: z.string(),
  releasedDate: z.string().nullish(),
  location: z
    .object({
      city: z.string().nullish(),
      region: z.string().nullish(),
      country: z.string().nullish(),
      remote: z.boolean().nullish(),
      hybrid: z.boolean().nullish(),
      fullLocation: z.string().nullish(),
    })
    .nullish(),
  department: Label,
  typeOfEmployment: Label,
});
const SmartRecruitersResponse = z.object({ totalFound: z.number(), content: z.array(SmartRecruitersPosting) });

export const SMARTRECRUITERS_PAGE = 100;

export const smartRecruitersUrl = (c: SmartRecruitersConfig, offset: number, q?: string) =>
  `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.companyId)}/postings?limit=${SMARTRECRUITERS_PAGE}&offset=${offset}` +
  (q ? `&q=${encodeURIComponent(q)}` : "");

export function mapSmartRecruiters(body: unknown, config: SmartRecruitersConfig): { totalFound: number; jobs: RawJob[] } {
  const parsed = parseOrThrow(SmartRecruitersResponse, body, "SmartRecruiters response");
  const jobs = parsed.content.map((p): RawJob => {
    const l = p.location;
    return {
      externalId: p.id,
      title: p.name,
      // Public job page (checked 2026-11-29).
      url: `https://jobs.smartrecruiters.com/${encodeURIComponent(config.companyId)}/${encodeURIComponent(p.id)}`,
      location: l?.fullLocation || [l?.city, l?.country?.toUpperCase()].filter(Boolean).join(", ") || undefined,
      workplaceHint: l?.remote ? "remote" : l?.hybrid ? "hybrid" : undefined,
      department: p.department?.label || undefined,
      employmentType: p.typeOfEmployment?.label || undefined,
      postedAt: p.releasedDate ?? undefined,
    };
  });
  return { totalFound: parsed.totalFound, jobs };
}

const fetchPage = async (config: SmartRecruitersConfig, ctx: FetchContext, offset: number, q?: string) =>
  mapSmartRecruiters(await ctx.http.getJson(smartRecruitersUrl(config, offset, q), { signal: ctx.signal }), config);

/** Page one search (or the whole board without `q`) into `into`, deduped by id, up to maxJobs. */
async function collect(
  config: SmartRecruitersConfig,
  ctx: FetchContext,
  into: Map<string, RawJob>,
  q: string | undefined,
  first?: Awaited<ReturnType<typeof fetchPage>>,
): Promise<void> {
  for (let offset = 0; into.size < ctx.maxJobs; offset += SMARTRECRUITERS_PAGE) {
    const page = offset === 0 && first ? first : await fetchPage(config, ctx, offset, q);
    for (const j of page.jobs) if (!into.has(j.externalId!)) into.set(j.externalId!, j);
    if (page.jobs.length < SMARTRECRUITERS_PAGE || offset + SMARTRECRUITERS_PAGE >= page.totalFound) return;
  }
}

/**
 * List every posting. A board larger than `maxJobs` (e.g. BoschGroup, 5k+) is searched once per
 * `searchTerms` entry instead, as for Workday, so matches aren't cut off by the cap.
 */
export const smartrecruiters: Adapter<SmartRecruitersConfig> = {
  type: "smartrecruiters",
  configSchema: SmartRecruitersConfig,
  async fetchJobs(config, ctx) {
    const jobs = new Map<string, RawJob>();
    const first = await fetchPage(config, ctx, 0);
    if (first.totalFound <= ctx.maxJobs || !ctx.searchTerms.length) {
      await collect(config, ctx, jobs, undefined, first);
    } else {
      for (const term of ctx.searchTerms) {
        if (jobs.size >= ctx.maxJobs) break;
        await collect(config, ctx, jobs, term);
      }
    }
    return [...jobs.values()].slice(0, ctx.maxJobs);
  },
};
