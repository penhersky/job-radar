import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeJobs, validateExtraction, type RawJob } from "@job-radar/core";
import type { HttpClient } from "../http/client";
import { silentLogger, type FetchContext } from "../types";
import { mapAshby } from "./ashby";
import { mapGreenhouse } from "./greenhouse";
import { lever, LEVER_PAGE, mapLever } from "./lever";
import { mapRecruitee } from "./recruitee";
import { mapRippling } from "./rippling";
import { mapSmartRecruiters } from "./smartrecruiters";
import { mapWorkable } from "./workable";
import { mapWorkday, type WorkdayConfig } from "./workday";

const insulet: WorkdayConfig = { origin: "https://insulet.wd5.myworkdayjobs.com", tenant: "insulet", site: "insuletcareers" };

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../test/fixtures/${path}`, import.meta.url)), "utf8"));

/** Snapshot-friendly view: everything except the long description. */
const summary = (jobs: RawJob[]) =>
  jobs.map(({ descriptionText, ...rest }) => ({ ...rest, descriptionChars: descriptionText?.length ?? 0 }));

function expectSaneJobs(jobs: RawJob[]) {
  expect(jobs.length).toBeGreaterThan(0);
  expect(validateExtraction(jobs, { mode: "setup", maxJobs: 2000 })).toMatchObject({ ok: true });
  for (const j of jobs) {
    expect(j.externalId).toBeTruthy();
    expect(j.url).toMatch(/^https:\/\//);
    expect(j.descriptionText ?? "").not.toMatch(/<\/?(p|div|li|span)\b|&lt;|&amp;|&quot;/);
    expect((j.descriptionText ?? "").length).toBeLessThanOrEqual(8000);
  }
  const { jobs: normalized, dropped } = normalizeJobs(jobs, { sourceId: "x", adapter: "ashby", ownerName: "X" });
  expect(dropped).toEqual([]);
  expect(normalized).toHaveLength(jobs.length);
}

describe.each([
  ["ashby", "ashby/elevenlabs.json", mapAshby],
  ["ashby", "ashby/supabase.json", mapAshby],
  ["lever", "lever/palantir.json", mapLever],
  ["lever", "lever/spotify.json", mapLever],
  ["greenhouse", "greenhouse/gitlab.json", mapGreenhouse],
  ["greenhouse", "greenhouse/vercel.json", mapGreenhouse],
  ["workable", "workable/zyte.json", mapWorkable],
  ["workable", "workable/stackbuilders.json", mapWorkable],
  ["workday", "workday/insulet-engineer.json", (b: unknown) => mapWorkday(b, insulet).jobs],
  ["smartrecruiters", "smartrecruiters/Ubisoft2.json", (b: unknown) => mapSmartRecruiters(b, { companyId: "Ubisoft2" }).jobs],
  ["recruitee", "recruitee/channable.json", mapRecruitee],
  ["rippling", "rippling/dynamo-ai.json", (b: unknown) => mapRippling(b).jobs],
] as const)("%s fixture %s", (_adapter, path, map) => {
  const jobs = map(fixture(path));

  it("maps to sane RawJobs", () => expectSaneJobs(jobs));
  it("matches the snapshot", () => expect(summary(jobs)).toMatchSnapshot());
});

describe("adapter specifics", () => {
  it("ashby: joins secondary locations, maps employment type and salary, skips unlisted", () => {
    const body = fixture("ashby/elevenlabs.json") as { jobs: Record<string, unknown>[] };
    const withSecondary = mapAshby(body).find((j) => j.location?.includes(";"));
    expect(withSecondary?.location?.split("; ").length).toBeGreaterThan(1);
    expect(mapAshby(body).some((j) => j.employmentType === "Full-time")).toBe(true);
    expect(mapAshby(body).some((j) => j.salary?.includes("$"))).toBe(true);

    const unlisted = { jobs: [{ ...body.jobs[0], isListed: false }, body.jobs[1]] };
    expect(mapAshby(unlisted)).toHaveLength(1);
  });

  it("lever: formats salary ranges and uses allLocations", () => {
    const jobs = mapLever(fixture("lever/spotify.json"));
    expect(jobs.some((j) => /^USD [\d,]+–[\d,]+ per year$/.test(j.salary ?? ""))).toBe(true);
    expect(jobs.some((j) => j.location === "New York, NY; San Francisco, CA")).toBe(true);
    expect(jobs.every((j) => j.postedAt && !Number.isNaN(Date.parse(j.postedAt)))).toBe(true);
  });

  it("greenhouse: decodes entity-escaped content and uses first_published", () => {
    const jobs = mapGreenhouse(fixture("greenhouse/vercel.json"));
    expect(jobs[0]?.descriptionText?.length).toBeGreaterThan(100);
    expect(jobs.every((j) => j.postedAt === undefined || !Number.isNaN(Date.parse(j.postedAt)))).toBe(true);
  });

  it("rejects an unexpected shape as a schema error", () => {
    expect(() => mapAshby({ results: [] })).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapLever({ jobs: [] })).toThrow(expect.objectContaining({ kind: "schema" }));
    expect(() => mapGreenhouse([{ id: "x" }])).toThrow(expect.objectContaining({ kind: "schema" }));
  });
});

describe("lever paging", () => {
  const posting = (i: number) => ({ id: `p${i}`, text: `Engineer ${i}`, hostedUrl: `https://jobs.lever.co/acme/p${i}` });

  function fakeHttp(pages: unknown[][]): { http: HttpClient; urls: string[] } {
    const urls: string[] = [];
    const http = {
      async getJson(url: string) {
        urls.push(url);
        return pages[urls.length - 1] ?? [];
      },
    } as unknown as HttpClient;
    return { http, urls };
  }

  const ctx = (http: HttpClient, maxJobs = 2000): FetchContext => ({
    http,
    log: silentLogger,
    signal: AbortSignal.timeout(5000),
    searchTerms: [],
    maxJobs,
  });

  it("pages while a full page comes back", async () => {
    const full = Array.from({ length: LEVER_PAGE }, (_, i) => posting(i));
    const { http, urls } = fakeHttp([full, [posting(9999)]]);
    const jobs = await lever.fetchJobs({ site: "acme", region: "eu" }, ctx(http));
    expect(jobs).toHaveLength(LEVER_PAGE + 1);
    expect(urls).toEqual([
      `https://api.eu.lever.co/v0/postings/acme?mode=json&limit=${LEVER_PAGE}&skip=0`,
      `https://api.eu.lever.co/v0/postings/acme?mode=json&limit=${LEVER_PAGE}&skip=${LEVER_PAGE}`,
    ]);
  });

  it("stops at maxJobs", async () => {
    const full = Array.from({ length: LEVER_PAGE }, (_, i) => posting(i));
    const { http, urls } = fakeHttp([full, full, full]);
    expect(await lever.fetchJobs({ site: "acme", region: "global" }, ctx(http, 600))).toHaveLength(600);
    expect(urls).toHaveLength(2);
  });
});
