import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import type { Adapter } from "../types";

export const RipplingConfig = z.object({
  slug: z.string().min(1),
});
export type RipplingConfig = z.infer<typeof RipplingConfig>;

const RipplingJob = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  department: z.object({ name: z.string().nullish(), displayName: z.string().nullish() }).nullish(),
  locations: z.array(z.object({ name: z.string().nullish(), workplaceType: z.string().nullish() })).nullish(),
});
// The board page's own data source (the same shape it embeds in __NEXT_DATA__); found 2026-11-29.
const RipplingResponse = z.object({
  items: z.array(RipplingJob),
  page: z.number().nullish(),
  totalPages: z.number().nullish(),
});

export const RIPPLING_PAGE = 50;

export const ripplingUrl = (c: RipplingConfig, page: number) =>
  `https://ats.rippling.com/api/v2/board/${encodeURIComponent(c.slug)}/jobs?page=${page}&pageSize=${RIPPLING_PAGE}`;

type RipplingItem = z.infer<typeof RipplingJob>;

/** A job with several locations comes back once per location (same id): merge them. */
function mergeById(items: RipplingItem[]): RipplingItem[] {
  const byId = new Map<string, RipplingItem>();
  for (const j of items) {
    const seen = byId.get(j.id);
    if (seen) seen.locations = [...(seen.locations ?? []), ...(j.locations ?? [])];
    else byId.set(j.id, { ...j, locations: [...(j.locations ?? [])] });
  }
  return [...byId.values()];
}

export function mapRippling(body: unknown): { totalPages: number | undefined; rows: number; jobs: RawJob[] } {
  const parsed = parseOrThrow(RipplingResponse, body, "Rippling response");
  const jobs = mergeById(parsed.items).map((j): RawJob => {
    const locations = j.locations ?? [];
    const names = [...new Set(locations.map((l) => l.name).filter((n): n is string => !!n))];
    const types = new Set(locations.map((l) => l.workplaceType).filter(Boolean));
    return {
      externalId: j.id,
      title: j.name,
      url: j.url,
      location: names.length ? names.join("; ") : undefined,
      // REMOTE | HYBRID | ON_SITE, per location; only a single shared value says anything about the job.
      workplaceHint: types.size === 1 ? [...types][0]! : undefined,
      department: j.department?.displayName || j.department?.name || undefined,
    };
  });
  return { totalPages: parsed.totalPages ?? undefined, rows: parsed.items.length, jobs };
}

export const rippling: Adapter<RipplingConfig> = {
  type: "rippling",
  configSchema: RipplingConfig,
  async fetchJobs(config, ctx) {
    const jobs = new Map<string, RawJob>();
    for (let page = 0; jobs.size < ctx.maxJobs; page++) {
      const r = mapRippling(await ctx.http.getJson(ripplingUrl(config, page), { signal: ctx.signal }));
      // A job split across a page boundary keeps its first page's locations; good enough.
      for (const j of r.jobs) if (!jobs.has(j.externalId!)) jobs.set(j.externalId!, j);
      if (r.rows < RIPPLING_PAGE || (r.totalPages !== undefined && page + 1 >= r.totalPages)) break;
    }
    return [...jobs.values()].slice(0, ctx.maxJobs);
  },
};
