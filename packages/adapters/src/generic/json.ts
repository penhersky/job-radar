import type { RawJob } from "@job-radar/core";
import { z } from "zod";
import { SourceError } from "../errors";
import type { Adapter, FetchContext } from "../types";
import { asIsoDate, asText, isUrlTemplate, renderTemplate, resolvePath } from "./paths";

// docs/adapters.md → json. These conventions are promised to the external config generator
// (docs/claude-project/knowledge/config-reference.md); keep the two in sync.

const Pagination = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({
    type: z.literal("offset"),
    param: z.string().min(1),
    sizeParam: z.string().min(1).optional(),
    size: z.number().int().min(1).max(1000),
    in: z.enum(["query", "body"]),
  }),
  z.object({
    type: z.literal("page"),
    param: z.string().min(1),
    start: z.number().int().min(0).default(1),
    in: z.enum(["query", "body"]),
  }),
]);

export const JsonConfig = z.object({
  request: z.object({
    url: z.string().url(),
    method: z.enum(["GET", "POST"]).default("GET"),
    /** No cookies or auth (checkConfigSafety). */
    headers: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
  }),
  pagination: Pagination.default({ type: "none" }),
  /** Dot path to the array of jobs; "" = the response itself. */
  itemsPath: z.string(),
  fields: z.object({
    externalId: z.string().optional(),
    title: z.string().min(1),
    /** Dot path to a full URL, or a template "https://x.com/jobs/{slug}". */
    url: z.string().min(1),
    location: z.string().optional(),
    department: z.string().optional(),
    postedAt: z.string().optional(),
    remote: z.string().optional(),
  }),
});
export type JsonConfig = z.infer<typeof JsonConfig>;

/** Safety net for endpoints that ignore the paging param. */
export const JSON_MAX_PAGES = 50;

interface PageRequest {
  url: string;
  body: unknown;
}

function withParams(config: JsonConfig, params: Record<string, number>): PageRequest {
  const p = config.pagination;
  if (p.type === "none" || !Object.keys(params).length) return { url: config.request.url, body: config.request.body };
  if (p.in === "query") {
    const url = new URL(config.request.url);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    return { url: url.href, body: config.request.body };
  }
  const body = config.request.body ?? {};
  if (typeof body !== "object" || Array.isArray(body) || body === null) {
    throw new SourceError("schema", "pagination in the body needs request.body to be a JSON object");
  }
  return { url: config.request.url, body: { ...body, ...params } };
}

export function pageRequest(config: JsonConfig, index: number): PageRequest {
  const p = config.pagination;
  if (p.type === "offset") return withParams(config, { [p.param]: index * p.size, ...(p.sizeParam ? { [p.sizeParam]: p.size } : {}) });
  if (p.type === "page") return withParams(config, { [p.param]: p.start + index });
  return withParams(config, {});
}

/** Map one response to RawJobs. Items without a title or URL are kept (empty) so validateExtraction can count them. */
export function mapJsonItems(body: unknown, config: JsonConfig, pageUrl: string): RawJob[] {
  const items = resolvePath(body, config.itemsPath);
  if (!Array.isArray(items)) {
    throw new SourceError("schema", `itemsPath "${config.itemsPath}" is not an array in the response`);
  }
  const f = config.fields;
  return items.map((item): RawJob => {
    const rawUrl = isUrlTemplate(f.url) ? renderTemplate(f.url, item) : asText(resolvePath(item, f.url));
    let url = "";
    if (rawUrl) {
      try {
        url = new URL(rawUrl, pageUrl).href;
      } catch {
        url = "";
      }
    }
    const remote = f.remote ? resolvePath(item, f.remote) : undefined;
    return {
      externalId: f.externalId ? asText(resolvePath(item, f.externalId)) : undefined,
      title: asText(resolvePath(item, f.title)) ?? "",
      url,
      location: f.location ? asText(resolvePath(item, f.location)) : undefined,
      department: f.department ? asText(resolvePath(item, f.department)) : undefined,
      postedAt: f.postedAt ? asIsoDate(resolvePath(item, f.postedAt)) : undefined,
      isRemote: typeof remote === "boolean" ? remote : undefined,
      workplaceHint: typeof remote === "string" ? remote : undefined,
    };
  });
}

async function fetchPage(config: JsonConfig, req: PageRequest, ctx: FetchContext): Promise<unknown> {
  const init = { signal: ctx.signal, headers: config.request.headers };
  return config.request.method === "POST" ? ctx.http.postJson(req.url, req.body ?? {}, init) : ctx.http.getJson(req.url, init);
}

export const json: Adapter<JsonConfig> = {
  type: "json",
  configSchema: JsonConfig,
  async fetchJobs(config, ctx) {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let firstPageSize = 0;
    for (let i = 0; i < JSON_MAX_PAGES && jobs.length < ctx.maxJobs; i++) {
      const req = pageRequest(config, i);
      const page = mapJsonItems(await fetchPage(config, req, ctx), config, req.url);
      if (i === 0) firstPageSize = page.length;
      const fresh = page.filter((j) => !j.url || !seen.has(j.url));
      // An endpoint that ignores the paging param returns the same page again: stop.
      if (i > 0 && fresh.length === 0) break;
      for (const j of fresh) if (j.url) seen.add(j.url);
      jobs.push(...fresh);

      const p = config.pagination;
      if (p.type === "none" || page.length === 0) break;
      if (p.type === "offset" && page.length < p.size) break;
      if (p.type === "page" && page.length < firstPageSize) break;
    }
    return jobs.slice(0, ctx.maxJobs);
  },
};
