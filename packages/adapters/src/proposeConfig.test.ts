import { describe, expect, it } from "vitest";
import { z } from "zod";
import { compileFilters, type RawJob } from "@job-radar/core";
import { createHttpClient } from "./http/client";
import { proposeConfig, type ProposeContext } from "./proposeConfig";
import type { AdapterRegistry } from "./registry";
import { silentLogger } from "./types";

let board: RawJob[] = [];
const registry: AdapterRegistry = {
  html: {
    type: "html",
    configSchema: z.object({ url: z.url(), headers: z.record(z.string(), z.string()).optional(), maxPages: z.number().default(1) }) as never,
    async fetchJobs() {
      return board;
    },
  },
};

const ctx: ProposeContext = {
  http: createHttpClient(),
  log: silentLogger,
  signal: AbortSignal.timeout(5000),
  searchTerms: [],
  maxJobs: 2000,
  registry,
};
const source = { id: "railway", url: "https://railway.com/careers", ownerName: "Railway" };
const propose = (config: unknown, extra: Partial<ProposeContext> = {}) => proposeConfig({ source, adapter: "html", config }, { ...ctx, ...extra });

describe("proposeConfig", () => {
  it("returns schema errors with paths", async () => {
    const p = await propose({ url: "not a url" });
    expect(p.ok).toBe(false);
    expect(p.errors[0]?.path).toBe("url");
  });

  it("rejects a foreign host before any request", async () => {
    const p = await propose({ url: "https://evil.example.org/jobs" });
    expect(p).toMatchObject({ ok: false, count: 0 });
    expect(p.errors[0]?.message).toMatch(/not on the source's domain/);
  });

  it("rejects an auth header", async () => {
    const p = await propose({ url: "https://railway.com/careers", headers: { Authorization: "Bearer x" } });
    expect(p.ok).toBe(false);
    expect(p.errors).toEqual([{ path: "headers.Authorization", message: 'credential header "Authorization" is not allowed' }]);
  });

  it("0 jobs fails validation in setup mode", async () => {
    board = [];
    const p = await propose({ url: "https://railway.com/careers" });
    expect(p).toMatchObject({ ok: false, count: 0, errors: [{ path: "", message: "no jobs found" }] });
  });

  it("valid → preview with defaults applied, filter results and counts", async () => {
    board = Array.from({ length: 25 }, (_, i) => ({
      title: i % 2 ? "Senior Backend Engineer" : "Account Executive",
      url: `https://railway.com/careers/${i}?utm_source=x`,
      location: "Remote",
    }));
    const filters = compileFilters({
      titles: { include: ["engineer"], exclude: ["account executive"], searchTerms: [] },
      location: { accept: ["remote"], reject: [], restrictedRegions: [], allowCities: [] },
    });
    const p = await propose({ url: "https://railway.com/careers" }, { filters });
    expect(p.ok).toBe(true);
    expect(p.config).toEqual({ url: "https://railway.com/careers", maxPages: 1 });
    expect(p.count).toBe(25);
    expect(p.preview).toHaveLength(20);
    expect(p.preview[1]).toMatchObject({ title: "Senior Backend Engineer", url: "https://railway.com/careers/1", workplace: "remote", filter: "pass" });
    expect(p.matching).toEqual({ pass: 12, review: 0, reject: 13 });
  });

  it("unknown adapter and browser configs", async () => {
    expect((await proposeConfig({ source, adapter: "workday", config: {} }, ctx)).errors[0]?.message).toMatch(/no "workday" adapter/);
    const b = await proposeConfig({ source, adapter: "browser", config: { url: "https://railway.com/careers" } }, ctx);
    expect(b).toMatchObject({ ok: null, needsWorkerTest: true });
  });

  it("a failing test run is reported, not thrown", async () => {
    const throwing: AdapterRegistry = {
      html: { ...registry.html!, fetchJobs: async () => Promise.reject(new Error("boom")) },
    };
    const p = await propose({ url: "https://railway.com/careers" }, { registry: throwing });
    expect(p).toMatchObject({ ok: false, errors: [{ message: "test run failed: error: boom" }] });
  });
});
