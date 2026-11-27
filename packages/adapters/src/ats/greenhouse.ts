import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { parseOrThrow } from "../parse";
import { decodeEntities, htmlToText } from "../text";
import type { Adapter } from "../types";

export const GreenhouseConfig = z.object({
  token: z.string().min(1),
  /** Where the board is hosted. The job board API is the same host for both (see docs/adapters.md). */
  region: z.enum(["global", "eu"]).default("global"),
});
export type GreenhouseConfig = z.infer<typeof GreenhouseConfig>;

const GreenhouseJob = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.string(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  first_published: z.string().nullish(),
  content: z.string().nullish(),
  departments: z.array(z.object({ name: z.string() })).nullish(),
});
const GreenhouseResponse = z.object({ jobs: z.array(GreenhouseJob) });

export const greenhouseUrl = (c: GreenhouseConfig) =>
  `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c.token)}/jobs?content=true`;

export function mapGreenhouse(body: unknown): RawJob[] {
  return parseOrThrow(GreenhouseResponse, body, "Greenhouse response").jobs.map((j) => ({
    externalId: String(j.id),
    title: j.title,
    url: j.absolute_url,
    location: j.location?.name?.trim() || undefined,
    department: j.departments?.[0]?.name,
    // No reliable created date; updated_at is deliberately not used.
    postedAt: j.first_published ?? undefined,
    // `content` is entity-escaped HTML: decode once, then strip tags.
    descriptionText: j.content ? htmlToText(decodeEntities(j.content)) || undefined : undefined,
  }));
}

export const greenhouse: Adapter<GreenhouseConfig> = {
  type: "greenhouse",
  configSchema: GreenhouseConfig,
  async fetchJobs(config, ctx) {
    return mapGreenhouse(await ctx.http.getJson(greenhouseUrl(config), { signal: ctx.signal }));
  },
};
