import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { HttpClient } from "../http/client";
import { silentLogger, type FetchContext } from "../types";
import { mapRecruitee } from "./recruitee";
import { mapRippling, rippling, RIPPLING_PAGE } from "./rippling";
import { mapSmartRecruiters, smartrecruiters, SMARTRECRUITERS_PAGE } from "./smartrecruiters";
import { mapWorkable } from "./workable";
import { mapWorkday, workday, WORKDAY_PAGE, type WorkdayConfig } from "./workday";

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../test/fixtures/${path}`, import.meta.url)), "utf8"));

const insulet: WorkdayConfig = { origin: "https://insulet.wd5.myworkdayjobs.com", tenant: "insulet", site: "insuletcareers" };

describe("workable, workday, smartrecruiters, recruitee, rippling specifics", () => {
  it("workable: merges the per-location rows of one job (same shortcode)", () => {
    const body = fixture("workable/zyte.json") as { jobs: { shortcode: string }[] };
    const jobs = mapWorkable(body);
    expect(jobs.length).toBe(new Set(body.jobs.map((j) => j.shortcode)).size);
    const am = jobs.find((j) => j.externalId === "4F3FD9D78C");
    expect(am?.location).toBe("Dublin, Ireland; London, United Kingdom; Warsaw, Poland");
    expect(am?.isRemote).toBe(true);
    expect(am?.url).toBe("https://apply.workable.com/j/4F3FD9D78C");
  });

  it("workday: builds {origin}/{site}{externalPath}, drops 'N Locations', keeps remoteType as a hint", () => {
    const jobs = mapWorkday(fixture("workday/insulet-engineer.json"), insulet).jobs;
    expect(jobs.every((j) => j.url.startsWith("https://insulet.wd5.myworkdayjobs.com/insuletcareers/job/"))).toBe(true);
    expect(jobs.some((j) => j.location === undefined)).toBe(true);
    expect(jobs.some((j) => j.workplaceHint === "Hybrid")).toBe(true);
    expect(jobs.every((j) => j.postedAt === undefined)).toBe(true);
  });

  it("smartrecruiters: public job URL and ISO dates", () => {
    const jobs = mapSmartRecruiters(fixture("smartrecruiters/Ubisoft2.json"), { companyId: "Ubisoft2" }).jobs;
    expect(jobs[0]?.url).toMatch(/^https:\/\/jobs\.smartrecruiters\.com\/Ubisoft2\/\d+$/);
    expect(jobs.every((j) => j.postedAt && !Number.isNaN(Date.parse(j.postedAt)))).toBe(true);
  });

  it("recruitee: salary, ISO date, workplace hint", () => {
    const jobs = mapRecruitee(fixture("recruitee/channable.json"));
    expect(jobs.some((j) => j.salary === "EUR 100,000–120,000 per year")).toBe(true);
    expect(jobs.every((j) => j.postedAt?.endsWith("Z"))).toBe(true);
    expect(jobs.some((j) => j.workplaceHint === "hybrid")).toBe(true);
  });

  it("rippling: a workplace type shared by every location becomes the hint", () => {
    const jobs = mapRippling(fixture("rippling/dynamo-ai.json")).jobs;
    expect(jobs.some((j) => j.workplaceHint === "REMOTE")).toBe(true);
    expect(jobs.every((j) => j.url.startsWith("https://ats.rippling.com/dynamo-ai/jobs/"))).toBe(true);
  });

  it("rejects unexpected shapes as schema errors", () => {
    expect(() => mapWorkable({ results: [] })).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapWorkday({ jobPostings: [{ title: 1 }] }, insulet)).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapSmartRecruiters({ content: [] }, { companyId: "x" })).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapRecruitee([])).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapRippling({ jobs: [] })).toThrow(expect.objectContaining({ kind: "schema" }));
  });
});

const ctx = (http: HttpClient, o: { maxJobs?: number; searchTerms?: string[] } = {}): FetchContext => ({
  http,
  log: silentLogger,
  signal: AbortSignal.timeout(5000),
  searchTerms: o.searchTerms ?? [],
  maxJobs: o.maxJobs ?? 2000,
});

describe("workday paging", () => {
  const posting = (term: string, i: number) => ({ title: `${term} ${i}`, externalPath: `/job/x/${term}-${i}`, locationsText: "Remote" });
  /** Fake board: `n` jobs per search, the first `shared` of them common to every search. */
  function board(n: number, shared = 0) {
    const calls: { offset: number; searchText: string }[] = [];
    const http = {
      async postJson(_url: string, body: { offset: number; limit: number; searchText: string }) {
        calls.push({ offset: body.offset, searchText: body.searchText });
        const all = Array.from({ length: n }, (_, i) => (i < shared ? posting("shared", i) : posting(body.searchText || "all", i)));
        // Like the real API: total only on the first page.
        return { total: body.offset === 0 ? n : 0, jobPostings: all.slice(body.offset, body.offset + body.limit) };
      },
    } as unknown as HttpClient;
    return { http, calls };
  }

  it("searches once per term, pages by 20 and dedupes by externalPath", async () => {
    const { http, calls } = board(45, 5);
    const jobs = await workday.fetchJobs(insulet, ctx(http, { searchTerms: ["engineer", "developer"] }));
    expect(jobs).toHaveLength(45 + 40);
    expect(calls).toEqual(
      ["engineer", "developer"].flatMap((searchText) => [0, 20, 40].map((offset) => ({ offset, searchText }))),
    );
  });

  it("without search terms lists everything; stops at maxJobs", async () => {
    const { http, calls } = board(1000);
    const jobs = await workday.fetchJobs(insulet, ctx(http, { maxJobs: 50 }));
    expect(jobs).toHaveLength(50);
    expect(calls).toHaveLength(Math.ceil(50 / WORKDAY_PAGE));
    expect(calls.every((c) => c.searchText === "")).toBe(true);
  });
});

describe("smartrecruiters paging", () => {
  function board(total: number, perTerm = 30) {
    const urls: string[] = [];
    const http = {
      async getJson(url: string) {
        urls.push(url);
        const u = new URL(url);
        const offset = Number(u.searchParams.get("offset"));
        const q = u.searchParams.get("q");
        const size = q ? perTerm : total;
        const content = Array.from({ length: Math.max(0, Math.min(SMARTRECRUITERS_PAGE, size - offset)) }, (_, i) => ({
          id: `${q ?? "all"}-${offset + i}`,
          name: `Job ${offset + i}`,
        }));
        return { totalFound: size, content };
      },
    } as unknown as HttpClient;
    return { http, urls };
  }

  it("lists a board that fits in maxJobs", async () => {
    const { http, urls } = board(250);
    expect(await smartrecruiters.fetchJobs({ companyId: "acme" }, ctx(http, { searchTerms: ["engineer"] }))).toHaveLength(250);
    expect(urls).toHaveLength(3);
  });

  it("searches per term when the board is larger than maxJobs", async () => {
    const { http, urls } = board(5000);
    const jobs = await smartrecruiters.fetchJobs({ companyId: "acme" }, ctx(http, { maxJobs: 200, searchTerms: ["engineer", "developer"] }));
    expect(jobs).toHaveLength(60);
    expect(urls.slice(1).map((u) => new URL(u).searchParams.get("q"))).toEqual(["engineer", "developer"]);
  });
});

it("rippling pages while full pages come back", async () => {
  const urls: string[] = [];
  const item = (i: number) => ({ id: `r${i}`, name: `Engineer ${i}`, url: `https://ats.rippling.com/acme/jobs/r${i}` });
  const http = {
    async getJson(url: string) {
      urls.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      const n = page === 0 ? RIPPLING_PAGE : 3;
      return { items: Array.from({ length: n }, (_, i) => item(page * RIPPLING_PAGE + i)), page, totalPages: 2 };
    },
  } as unknown as HttpClient;
  expect(await rippling.fetchJobs({ slug: "acme" }, ctx(http))).toHaveLength(RIPPLING_PAGE + 3);
  expect(urls).toHaveLength(2);
});
