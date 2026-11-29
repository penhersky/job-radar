import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import { htmlToText, MAX_DESCRIPTION, plain } from "../text";
import type { Adapter } from "../types";

export const RecruiteeConfig = z.object({
  company: z.string().min(1),
});
export type RecruiteeConfig = z.infer<typeof RecruiteeConfig>;

const Num = z.union([z.string(), z.number()]).nullish();
const RecruiteeOffer = z.object({
  id: z.number(),
  title: z.string(),
  careers_url: z.string(),
  location: z.string().nullish(),
  city: z.string().nullish(),
  country: z.string().nullish(),
  remote: z.boolean().nullish(),
  hybrid: z.boolean().nullish(),
  on_site: z.boolean().nullish(),
  published_at: z.string().nullish(),
  department: z.string().nullish(),
  employment_type_code: z.string().nullish(),
  description: z.string().nullish(),
  requirements: z.string().nullish(),
  salary: z.object({ min: Num, max: Num, period: z.string().nullish(), currency: z.string().nullish() }).nullish(),
});
const RecruiteeResponse = z.object({ offers: z.array(RecruiteeOffer) });

export const recruiteeUrl = (c: RecruiteeConfig) => `https://${encodeURIComponent(c.company)}.recruitee.com/api/offers/`;

/** "2026-11-25 13:20:12 UTC" → ISO. */
function isoDate(s: string | null | undefined): string | undefined {
  if (!s) return undefined;
  const t = Date.parse(s.replace(" UTC", "Z").replace(" ", "T"));
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

function employment(code: string | null | undefined): string | undefined {
  if (!code) return undefined;
  if (code.startsWith("fulltime")) return "Full-time";
  if (code.startsWith("parttime")) return "Part-time";
  return code.replace(/_/g, " ");
}

function salary(s: z.infer<typeof RecruiteeOffer>["salary"]): string | undefined {
  if (!s || (s.min == null && s.max == null)) return undefined;
  const n = (v: string | number | null | undefined) => (v == null || v === "" ? "" : Number(v).toLocaleString("en-US"));
  const range = s.min != null && s.max != null ? `${n(s.min)}–${n(s.max)}` : n(s.min ?? s.max);
  return [s.currency, range, s.period ? `per ${s.period}` : ""].filter(Boolean).join(" ");
}

export function mapRecruitee(body: unknown): RawJob[] {
  return parseOrThrow(RecruiteeResponse, body, "Recruitee response").offers.map((o) => ({
    externalId: String(o.id),
    title: o.title,
    url: o.careers_url,
    location: o.location || [o.city, o.country].filter(Boolean).join(", ") || undefined,
    workplaceHint: o.remote ? "remote" : o.hybrid ? "hybrid" : o.on_site ? "onsite" : undefined,
    department: o.department || undefined,
    employmentType: employment(o.employment_type_code),
    salary: salary(o.salary),
    postedAt: isoDate(o.published_at),
    descriptionText: plain([htmlToText(o.description), htmlToText(o.requirements)].filter(Boolean).join("\n\n"), MAX_DESCRIPTION),
  }));
}

export const recruitee: Adapter<RecruiteeConfig> = {
  type: "recruitee",
  configSchema: RecruiteeConfig,
  async fetchJobs(config, ctx) {
    return mapRecruitee(await ctx.http.getJson(recruiteeUrl(config), { signal: ctx.signal })).slice(0, ctx.maxJobs);
  },
};
