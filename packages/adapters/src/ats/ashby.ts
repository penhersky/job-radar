import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import { plain } from "../text";
import type { Adapter } from "../types";

export const AshbyConfig = z.object({ board: z.string().min(1) });
export type AshbyConfig = z.infer<typeof AshbyConfig>;

const AshbyJob = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string().nullish(),
  secondaryLocations: z.array(z.object({ location: z.string().nullish() })).nullish(),
  department: z.string().nullish(),
  team: z.string().nullish(),
  isRemote: z.boolean().nullish(),
  workplaceType: z.string().nullish(),
  employmentType: z.string().nullish(),
  publishedAt: z.string().nullish(),
  jobUrl: z.string(),
  descriptionPlain: z.string().nullish(),
  isListed: z.boolean().nullish(),
  compensation: z
    .object({
      compensationTierSummary: z.string().nullish(),
      scrapeableCompensationSalarySummary: z.string().nullish(),
    })
    .nullish(),
});
const AshbyResponse = z.object({ jobs: z.array(AshbyJob) });

const EMPLOYMENT: Record<string, string> = {
  FullTime: "Full-time",
  PartTime: "Part-time",
  Intern: "Internship",
  Contract: "Contract",
  Temporary: "Temporary",
};

export const ashbyUrl = (board: string) =>
  `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`;

export function mapAshby(body: unknown): RawJob[] {
  const { jobs } = parseOrThrow(AshbyResponse, body, "Ashby response");
  return jobs
    .filter((j) => j.isListed !== false)
    .map((j) => {
      const locations = [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)]
        .map((l) => l?.trim())
        .filter((l): l is string => !!l);
      return {
        externalId: j.id,
        title: j.title,
        url: j.jobUrl,
        location: [...new Set(locations)].join("; ") || undefined,
        isRemote: j.isRemote ?? undefined,
        workplaceHint: j.workplaceType ?? undefined,
        department: j.department ?? j.team ?? undefined,
        employmentType: j.employmentType ? (EMPLOYMENT[j.employmentType] ?? j.employmentType) : undefined,
        salary:
          j.compensation?.compensationTierSummary ?? j.compensation?.scrapeableCompensationSalarySummary ?? undefined,
        postedAt: j.publishedAt ?? undefined,
        descriptionText: plain(j.descriptionPlain),
      };
    });
}

export const ashby: Adapter<AshbyConfig> = {
  type: "ashby",
  configSchema: AshbyConfig,
  async fetchJobs(config, ctx) {
    return mapAshby(await ctx.http.getJson(ashbyUrl(config.board), { signal: ctx.signal }));
  },
};
