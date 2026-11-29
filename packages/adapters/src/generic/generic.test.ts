import { describe, expect, it } from "vitest";
import { validateExtraction } from "@job-radar/core";
import type { HttpClient } from "../http/client";
import { checkConfigSafety } from "../safety";
import { silentLogger, type FetchContext } from "../types";
import { BrowserConfig } from "./browserConfig";
import { extractHtml, html, HtmlConfig, isSameSite } from "./html";
import { json, JSON_MAX_PAGES, JsonConfig, mapJsonItems, pageRequest } from "./json";
import { asIsoDate, asText, renderTemplate, resolvePath } from "./paths";

const ctx = (http: HttpClient, maxJobs = 2000): FetchContext => ({
  http,
  log: silentLogger,
  signal: AbortSignal.timeout(5000),
  searchTerms: [],
  maxJobs,
});

describe("paths", () => {
  const item = { id: 7, slug: "senior dev", team: { name: "Eng" }, offices: [{ name: "Kyiv" }, { name: "Remote" }], tags: ["a", "b"] };

  it("walks keys and numeric indexes; '' is the value itself", () => {
    expect(resolvePath(item, "team.name")).toBe("Eng");
    expect(resolvePath(item, "offices.1.name")).toBe("Remote");
    expect(resolvePath([1, 2], "")).toEqual([1, 2]);
    expect(resolvePath(item, "offices.x")).toBeUndefined();
    expect(resolvePath(item, "nope.deeper")).toBeUndefined();
  });

  it("reads own properties only", () => {
    expect(resolvePath(item, "__proto__")).toBeUndefined();
    expect(resolvePath(item, "constructor")).toBeUndefined();
    expect(resolvePath(item, "slug.length")).toBeUndefined();
  });

  it("renders templates with URL-encoded values; missing values → undefined", () => {
    expect(renderTemplate("https://acme.dev/jobs/{slug}?id={ id }", item)).toBe("https://acme.dev/jobs/senior%20dev?id=7");
    expect(renderTemplate("https://acme.dev/jobs/{missing}", item)).toBeUndefined();
    expect(renderTemplate("https://acme.dev/jobs/{team}", item)).toBeUndefined();
  });

  it("text and dates", () => {
    expect(asText(["Kyiv", " Remote "])).toBe("Kyiv; Remote");
    expect(asText({ a: 1 })).toBeUndefined();
    expect(asIsoDate(1764400000)).toBe(new Date(1764400000_000).toISOString());
    expect(asIsoDate("1764400000000")).toBe(new Date(1764400000000).toISOString());
    expect(asIsoDate("2026-11-25")).toBe("2026-11-25T00:00:00.000Z");
    expect(asIsoDate("soon")).toBeUndefined();
  });
});

describe("json adapter", () => {
  const base = JsonConfig.parse({
    request: { url: "https://acme.dev/api/jobs?lang=en" },
    itemsPath: "data.jobs",
    fields: { title: "title", url: "https://acme.dev/careers/{slug}", externalId: "id", location: "location.name", remote: "isRemote", postedAt: "publishedAt" },
  });

  it("maps items with templates, dot paths and remote/date fields", () => {
    const body = { data: { jobs: [{ id: 1, title: "Backend Engineer", slug: "backend", location: { name: "Kyiv" }, isRemote: true, publishedAt: "2026-11-01" }] } };
    expect(mapJsonItems(body, base, base.request.url)).toEqual([
      { externalId: "1", title: "Backend Engineer", url: "https://acme.dev/careers/backend", location: "Kyiv", department: undefined, postedAt: "2026-11-01T00:00:00.000Z", isRemote: true, workplaceHint: undefined },
    ]);
  });

  it("a dot-path URL may be relative to the endpoint; string remote → workplace hint", () => {
    const cfg = JsonConfig.parse({ ...base, itemsPath: "", fields: { title: "t", url: "href", remote: "mode" } });
    const [job] = mapJsonItems([{ t: "Dev", href: "/jobs/1", mode: "Hybrid" }], cfg, cfg.request.url);
    expect(job).toMatchObject({ url: "https://acme.dev/jobs/1", workplaceHint: "Hybrid" });
  });

  it("keeps items without title/url empty so validation can count them; a non-array path is a schema error", () => {
    const jobs = mapJsonItems({ data: { jobs: [{}, {}] } }, base, base.request.url);
    expect(jobs.map((j) => [j.title, j.url])).toEqual([["", ""], ["", ""]]);
    expect(validateExtraction(jobs, { mode: "setup", maxJobs: 2000 }).ok).toBe(false);
    expect(() => mapJsonItems({ data: {} }, base, base.request.url)).toThrow(expect.objectContaining({ kind: "schema" }));
  });

  it("builds offset/page requests in the query or the body", () => {
    const offset = JsonConfig.parse({ ...base, pagination: { type: "offset", param: "offset", sizeParam: "limit", size: 50, in: "query" } });
    expect(pageRequest(offset, 2).url).toBe("https://acme.dev/api/jobs?lang=en&offset=100&limit=50");
    const page = JsonConfig.parse({ ...base, request: { url: base.request.url, method: "POST", body: { q: "" } }, pagination: { type: "page", param: "page", in: "body" } });
    expect(pageRequest(page, 0).body).toEqual({ q: "", page: 1 });
    const badBody = JsonConfig.parse({ ...page, request: { ...page.request, body: [1] } });
    expect(() => pageRequest(badBody, 0)).toThrow(expect.objectContaining({ kind: "schema" }));
  });

  function api(pages: (i: number) => unknown[]) {
    const calls: { url: string; body?: unknown; headers?: Record<string, string> }[] = [];
    const respond = (url: string) => {
      const u = new URL(url);
      const i = Number(u.searchParams.get("page") ?? 1) - 1;
      return { data: { jobs: pages(i) } };
    };
    const http = {
      async getJson(url: string, init?: { headers?: Record<string, string> }) {
        calls.push({ url, headers: init?.headers });
        return respond(url);
      },
      async postJson(url: string, body: unknown) {
        calls.push({ url, body });
        return { data: { jobs: pages(((body as { page?: number }).page ?? 1) - 1) } };
      },
    } as unknown as HttpClient;
    return { http, calls };
  }
  const jobsOn = (i: number, n: number) => Array.from({ length: n }, (_, k) => ({ title: `Engineer ${i}-${k}`, slug: `${i}-${k}` }));
  const paged = JsonConfig.parse({ ...base, request: { url: base.request.url, headers: { Accept: "application/json" } }, pagination: { type: "page", param: "page", in: "query" } });

  it("pages until a short page and sends the configured headers", async () => {
    const { http, calls } = api((i) => jobsOn(i, i < 2 ? 10 : 4));
    expect(await json.fetchJobs(paged, ctx(http))).toHaveLength(24);
    expect(calls).toHaveLength(3);
    expect(calls[0]!.headers).toEqual({ Accept: "application/json" });
  });

  it("stops when the endpoint ignores the paging param (same page again)", async () => {
    const { http, calls } = api(() => jobsOn(0, 10));
    expect(await json.fetchJobs(paged, ctx(http))).toHaveLength(10);
    expect(calls).toHaveLength(2);
  });

  it("stops at maxJobs and at the page cap", async () => {
    const { http } = api((i) => jobsOn(i, 10));
    expect(await json.fetchJobs(paged, ctx(http, 35))).toHaveLength(35);
    const { http: endless, calls } = api((i) => jobsOn(i, 10));
    await json.fetchJobs(paged, ctx(endless, 100_000));
    expect(calls).toHaveLength(JSON_MAX_PAGES);
  });

  it("POSTs the body with the page param", async () => {
    const post = JsonConfig.parse({ ...paged, request: { url: base.request.url, method: "POST", body: { q: "" } }, pagination: { type: "page", param: "page", in: "body" } });
    const { http, calls } = api((i) => jobsOn(i, i === 0 ? 3 : 0));
    expect(await json.fetchJobs(post, ctx(http))).toHaveLength(3);
    expect(calls[0]!.body).toEqual({ q: "", page: 1 });
  });
});

describe("html adapter", () => {
  const page = (n: number, next?: string) => `
    <nav><a href="/about">About</a></nav>
    <ul class="jobs">
      ${[1, 2, 3].map((i) => `<li data-job><a href="/careers/${n}-${i}"><h3> Engineer\n ${n}-${i} </h3></a><span class="loc">Remote</span></li>`).join("")}
    </ul>
    ${next ? `<a rel="next" href="${next}">Next</a>` : ""}`;
  const config = HtmlConfig.parse({
    url: "https://acme.dev/careers",
    itemSelector: "li[data-job]",
    fields: { title: { selector: "h3" }, url: { selector: "a", attr: "href" }, location: { selector: ".loc" } },
    pagination: { nextSelector: "a[rel=next]", maxPages: 5 },
  });

  it("extracts with relative selectors, collapses text, resolves URLs", () => {
    const r = extractHtml(page(1, "?page=2"), config, "https://acme.dev/careers");
    expect(r.jobs[0]).toEqual({ title: "Engineer 1-1", url: "https://acme.dev/careers/1-1", location: "Remote", department: undefined });
    expect(r.next).toBe("https://acme.dev/careers?page=2");
  });

  it("omitting the selector uses the item itself", () => {
    const cfg = { itemSelector: "a.job", fields: { title: {}, url: { attr: "href" } } };
    const r = extractHtml(`<a class="job" href="https://acme.dev/j/1">Data Engineer</a>`, cfg, "https://acme.dev/");
    expect(r.jobs).toEqual([{ title: "Data Engineer", url: "https://acme.dev/j/1", location: undefined, department: undefined }]);
  });

  it("an invalid selector is a schema error", () => {
    expect(() => extractHtml("<p/>", { ...config, itemSelector: "li[" }, "https://acme.dev/")).toThrow(expect.objectContaining({ kind: "schema" }));
  });

  function site(pages: Record<string, string>) {
    const urls: string[] = [];
    const http = {
      async getText(url: string) {
        urls.push(url);
        return pages[url] ?? "";
      },
    } as unknown as HttpClient;
    return { http, urls };
  }

  it("follows next links on the same site up to maxPages, never loops", async () => {
    const { http, urls } = site({
      "https://acme.dev/careers": page(1, "/careers?page=2"),
      "https://acme.dev/careers?page=2": page(2, "/careers"),
    });
    expect(await html.fetchJobs(config, ctx(http))).toHaveLength(6);
    expect(urls).toEqual(["https://acme.dev/careers", "https://acme.dev/careers?page=2"]);
  });

  it("does not follow a next link to another site", async () => {
    const { http, urls } = site({ "https://acme.dev/careers": page(1, "https://evil.example.org/p2") });
    expect(await html.fetchJobs(config, ctx(http))).toHaveLength(3);
    expect(urls).toHaveLength(1);
    expect(isSameSite("https://jobs.acme.dev/x", "https://acme.dev/careers")).toBe(true);
    expect(isSameSite("javascript:alert(1)", "https://acme.dev/")).toBe(false);
  });
});

describe("generic config safety", () => {
  const SRC = "https://acme.dev/careers";
  const jsonCfg = (url: string) => ({ request: { url: "https://acme.dev/api/jobs" }, itemsPath: "jobs", fields: { title: "title", url } });

  it("a json fields.url dot path passes; a template is checked like any URL", () => {
    expect(checkConfigSafety("json", jsonCfg("absoluteUrl"), SRC)).toEqual([]);
    expect(checkConfigSafety("json", jsonCfg("https://acme.dev/jobs/{slug}"), SRC)).toEqual([]);
    expect(checkConfigSafety("json", jsonCfg("https://evil.example.org/{slug}"), SRC).map((i) => i.path)).toEqual(["fields.url"]);
  });

  it("an html fields.url selector object passes", () => {
    expect(checkConfigSafety("html", { url: SRC, itemSelector: "li", fields: { title: {}, url: { selector: "a", attr: "href" } } }, SRC)).toEqual([]);
  });

  it("browser config: html + waitForSelector, timeout defaults to 30 s", () => {
    const c = BrowserConfig.parse({ url: SRC, itemSelector: "li", waitForSelector: "li", fields: { title: {}, url: { attr: "href" } } });
    expect(c.timeoutMs).toBe(30_000);
    expect(BrowserConfig.safeParse({ url: SRC, itemSelector: "li", fields: { title: {}, url: {} } }).success).toBe(false);
  });
});
