import { load, type CheerioAPI } from "cheerio";
import type { RawJob } from "@job-radar/core";
import { getDomain } from "tldts";
import { z } from "zod";
import { SourceError } from "../errors";
import type { Adapter } from "../types";

// docs/adapters.md → html. Also the extraction step of the browser adapter.

/** `selector` is relative to the item (omit = the item itself); `attr` reads an attribute (omit = text). */
export const FieldSel = z.object({
  selector: z.string().min(1).optional(),
  attr: z.string().min(1).optional(),
});
export type FieldSel = z.infer<typeof FieldSel>;

export const HtmlFields = z.object({
  title: FieldSel,
  url: FieldSel,
  location: FieldSel.optional(),
  department: FieldSel.optional(),
});

export const HtmlPagination = z.object({
  nextSelector: z.string().min(1),
  maxPages: z.number().int().min(1).max(10),
});

export const HtmlConfig = z.object({
  url: z.string().url(),
  itemSelector: z.string().min(1),
  fields: HtmlFields,
  pagination: HtmlPagination.optional(),
});
export type HtmlConfig = z.infer<typeof HtmlConfig>;

/** Field values are one line: every run of whitespace (newlines included) becomes one space. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export type Extraction = Pick<HtmlConfig, "itemSelector" | "fields" | "pagination">;

export interface ExtractResult {
  jobs: RawJob[];
  /** Absolute URL of the next page (pagination.nextSelector), if any. */
  next?: string;
}

function absolute(href: string | undefined, base: string): string {
  if (!href) return "";
  try {
    return new URL(href, base).href;
  } catch {
    return "";
  }
}

/** cheerio throws on a bad selector; that is a config problem, so a schema error. */
function guard<T>(run: () => T, what: string): T {
  try {
    return run();
  } catch (e) {
    throw new SourceError("schema", `invalid ${what}: ${(e as Error).message}`);
  }
}

/**
 * Run the selectors on one page. Items without a title or URL are kept (empty) so
 * validateExtraction can count them. Relative URLs are resolved against `pageUrl`.
 */
export function extractHtml(html: string, config: Extraction, pageUrl: string): ExtractResult {
  const $ = load(html);
  const items = guard(() => $(config.itemSelector), `itemSelector "${config.itemSelector}"`);

  const pick = (el: Parameters<CheerioAPI>[0], sel: FieldSel | undefined, name: string): string | undefined => {
    if (!sel) return undefined;
    const node = sel.selector ? guard(() => $(el).find(sel.selector!).first(), `fields.${name}.selector "${sel.selector}"`) : $(el);
    if (!node.length) return undefined;
    const v = sel.attr ? node.attr(sel.attr) : node.text();
    return v === undefined ? undefined : oneLine(v) || undefined;
  };

  const jobs = items.toArray().map(
    (el): RawJob => ({
      title: pick(el, config.fields.title, "title") ?? "",
      url: absolute(pick(el, config.fields.url, "url"), pageUrl),
      location: pick(el, config.fields.location, "location"),
      department: pick(el, config.fields.department, "department"),
    }),
  );

  let next: string | undefined;
  if (config.pagination) {
    const sel = config.pagination.nextSelector;
    const href = guard(() => $(sel).first(), `pagination.nextSelector "${sel}"`).attr("href");
    next = absolute(href, pageUrl) || undefined;
  }
  return { jobs, next };
}

/** Pages a config may follow: same registrable domain as its own URL, http(s) only. */
export function isSameSite(url: string, base: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const d = getDomain(u.hostname);
    return d !== null && d === getDomain(new URL(base).hostname);
  } catch {
    return false;
  }
}

export const HTML_ACCEPT = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8";

export const html: Adapter<HtmlConfig> = {
  type: "html",
  configSchema: HtmlConfig,
  async fetchJobs(config, ctx) {
    const jobs: RawJob[] = [];
    const visited = new Set<string>();
    let url: string | undefined = config.url;
    const maxPages = config.pagination?.maxPages ?? 1;
    for (let page = 0; url && page < maxPages && jobs.length < ctx.maxJobs; page++) {
      visited.add(url);
      const body = await ctx.http.getText(url, { signal: ctx.signal, headers: { Accept: HTML_ACCEPT } });
      const r = extractHtml(body, config, url);
      jobs.push(...r.jobs);
      // Next links come from the page itself: follow them only on the config's own site.
      url = r.next && !visited.has(r.next) && isSameSite(r.next, config.url) ? r.next : undefined;
    }
    return jobs.slice(0, ctx.maxJobs);
  },
};
