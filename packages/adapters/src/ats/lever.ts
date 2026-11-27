import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import { htmlToText, MAX_DESCRIPTION, plain } from "../text";
import type { Adapter } from "../types";

export const LeverConfig = z.object({
  site: z.string().min(1),
  region: z.enum(["global", "eu"]).default("global"),
});
export type LeverConfig = z.infer<typeof LeverConfig>;

const LeverPosting = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: z.string(),
  categories: z
    .object({
      location: z.string().nullish(),
      team: z.string().nullish(),
      department: z.string().nullish(),
      commitment: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    })
    .nullish(),
  workplaceType: z.string().nullish(),
  createdAt: z.number().nullish(),
  descriptionPlain: z.string().nullish(),
  lists: z.array(z.object({ text: z.string().nullish(), content: z.string().nullish() })).nullish(),
  additionalPlain: z.string().nullish(),
  salaryRange: z
    .object({
      min: z.number().nullish(),
      max: z.number().nullish(),
      currency: z.string().nullish(),
      interval: z.string().nullish(),
    })
    .nullish(),
});
const LeverResponse = z.array(LeverPosting);

export const LEVER_PAGE = 500;

export const leverUrl = (c: LeverConfig, skip: number) =>
  `https://api.${c.region === "eu" ? "eu." : ""}lever.co/v0/postings/${encodeURIComponent(c.site)}?mode=json&limit=${LEVER_PAGE}&skip=${skip}`;

function salary(r: z.infer<typeof LeverPosting>["salaryRange"]): string | undefined {
  if (!r || (r.min == null && r.max == null)) return undefined;
  const n = (v: number | null | undefined) => (v == null ? "" : v.toLocaleString("en-US"));
  const range = r.min != null && r.max != null ? `${n(r.min)}–${n(r.max)}` : n(r.min ?? r.max);
  const interval = r.interval?.replace(/-salary$/, "").replace(/-/g, " ");
  return [r.currency, range, interval].filter(Boolean).join(" ");
}

export function mapLever(body: unknown): RawJob[] {
  return parseOrThrow(LeverResponse, body, "Lever response").map((p) => {
    const all = p.categories?.allLocations?.filter(Boolean) ?? [];
    const description = [
      p.descriptionPlain,
      ...(p.lists ?? []).map((l) => [l.text, htmlToText(l.content)].filter(Boolean).join("\n")),
      p.additionalPlain,
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      externalId: p.id,
      title: p.text,
      url: p.hostedUrl,
      location: (all.length ? all.join("; ") : p.categories?.location) ?? undefined,
      workplaceHint: p.workplaceType ?? undefined,
      department: p.categories?.department ?? p.categories?.team ?? undefined,
      employmentType: p.categories?.commitment ?? undefined,
      salary: salary(p.salaryRange),
      postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : undefined,
      descriptionText: plain(description, MAX_DESCRIPTION),
    };
  });
}

export const lever: Adapter<LeverConfig> = {
  type: "lever",
  configSchema: LeverConfig,
  async fetchJobs(config, ctx) {
    const jobs: RawJob[] = [];
    for (let skip = 0; jobs.length < ctx.maxJobs; skip += LEVER_PAGE) {
      const page = await ctx.http.getJson(leverUrl(config, skip), { signal: ctx.signal });
      const mapped = mapLever(page);
      jobs.push(...mapped);
      if (mapped.length < LEVER_PAGE) break;
    }
    return jobs.slice(0, ctx.maxJobs);
  },
};
