import { describe, expect, it } from "vitest";
import type { RawJob } from "./types";
import { validateExtraction } from "./validateExtraction";

const jobs = (n: number, f: (i: number) => Partial<RawJob> = () => ({})): RawJob[] =>
  Array.from({ length: n }, (_, i) => ({ title: `Software Engineer ${i}`, url: `https://acme.com/jobs/${i}`, ...f(i) }));

describe("validateExtraction", () => {
  it("accepts a normal job list", () => {
    expect(validateExtraction(jobs(12), { mode: "setup", maxJobs: 2000 })).toMatchObject({ ok: true, errors: [] });
  });

  it("requires ≥ 1 job in setup mode only", () => {
    expect(validateExtraction([], { mode: "setup", maxJobs: 2000 }).ok).toBe(false);
    expect(validateExtraction([], { mode: "scan", maxJobs: 2000 }).ok).toBe(true);
  });

  it("rejects navigation links picked up as jobs", () => {
    const nav = ["About us", "Blog", "Careers", "Privacy Policy", "Contact", "Sign in", "Home", "See all jobs"];
    const out = validateExtraction(
      nav.map((title, i) => ({ title, url: `https://acme.com/${i}` })),
      { mode: "setup", maxJobs: 2000 },
    );
    expect(out.ok).toBe(false);
    expect(out.errors.join()).toMatch(/plausible job title/);
  });

  it("rejects missing URLs, duplicates and identical titles", () => {
    expect(validateExtraction(jobs(10, () => ({ url: "" })), { mode: "scan", maxJobs: 2000 }).errors.join()).toMatch(/http\(s\) URL/);
    expect(validateExtraction(jobs(10, () => ({ url: "https://acme.com/jobs" })), { mode: "scan", maxJobs: 2000 }).errors.join()).toMatch(/unique/);
    expect(validateExtraction(jobs(5, () => ({ title: "Apply now please" })), { mode: "scan", maxJobs: 2000 }).errors.join()).toMatch(/identical/);
  });

  it("enforces maxJobs", () => {
    expect(validateExtraction(jobs(11), { mode: "scan", maxJobs: 10 }).errors.join()).toMatch(/maxJobs/);
  });
});
