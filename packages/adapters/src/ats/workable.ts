import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import { htmlToText } from "../text";
import type { Adapter } from "../types";

export const WorkableConfig = z.object({
  account: z.string().min(1),
});
export type WorkableConfig = z.infer<typeof WorkableConfig>;

const WorkableLocation = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
  hidden: z.boolean().nullish(),
});

// docs/adapters.md → workable: variant A (widget API), confirmed 2026-11-29. One row per job *location*:
// a job with three locations comes back three times with the same shortcode.
const WorkableJob = z.object({
  title: z.string(),
  shortcode: z.string(),
  url: z.string(),
  employment_type: z.string().nullish(),
  telecommuting: z.boolean().nullish(),
  department: z.string().nullish(),
  published_on: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  country: z.string().nullish(),
  locations: z.array(WorkableLocation).nullish(),
  description: z.string().nullish(),
});
const WorkableResponse = z.object({ jobs: z.array(WorkableJob) });

export const workableUrl = (c: WorkableConfig) =>
  `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(c.account)}?details=true`;

const place = (l: { city?: string | null; country?: string | null }) => [l.city, l.country].filter(Boolean).join(", ");

export function mapWorkable(body: unknown): RawJob[] {
  const rows = parseOrThrow(WorkableResponse, body, "Workable response").jobs;
  const byCode = new Map<string, { job: RawJob; places: string[] }>();
  for (const j of rows) {
    const places = [place(j), ...(j.locations ?? []).filter((l) => !l.hidden).map(place)].filter(Boolean);
    const seen = byCode.get(j.shortcode);
    if (seen) {
      seen.places.push(...places);
      continue;
    }
    byCode.set(j.shortcode, {
      places,
      job: {
        externalId: j.shortcode,
        title: j.title,
        url: j.url,
        isRemote: j.telecommuting ?? undefined,
        department: j.department || undefined,
        employmentType: j.employment_type || undefined,
        postedAt: j.published_on && !Number.isNaN(Date.parse(j.published_on)) ? new Date(j.published_on).toISOString() : undefined,
        descriptionText: htmlToText(j.description) || undefined,
      },
    });
  }
  return [...byCode.values()].map(({ job, places }) => {
    const unique = [...new Set(places)];
    return unique.length ? { ...job, location: unique.join("; ") } : job;
  });
}

export const workable: Adapter<WorkableConfig> = {
  type: "workable",
  configSchema: WorkableConfig,
  async fetchJobs(config, ctx) {
    const body = await ctx.http.getJson(workableUrl(config), { signal: ctx.signal });
    return mapWorkable(body).slice(0, ctx.maxJobs);
  },
};
