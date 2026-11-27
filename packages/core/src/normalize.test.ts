import { describe, expect, it } from "vitest";
import { detectWorkplace, jobKey, normalizeJobs, normalizeTitle, normalizeUrl } from "./normalize";

describe("normalizeTitle", () => {
  it.each([
    ["Senior Software Engineer (m/f/d)", "Senior Software Engineer"],
    ["Backend Developer (w/m/d) ", "Backend Developer"],
    ["Fullstack Engineer [m/w/x]", "Fullstack Engineer"],
    ["Frontend Engineer (all genders)", "Frontend Engineer"],
    ["  Staff   Engineer\n– Platform ", "Staff Engineer – Platform"],
    ["Engineer (Node.js)", "Engineer (Node.js)"],
  ])("%j → %j", (input, expected) => expect(normalizeTitle(input)).toBe(expected));
});

describe("normalizeUrl", () => {
  it.each([
    ["https://Jobs.Lever.co/acme/123/?lever-source=LinkedIn#apply", "https://jobs.lever.co/acme/123"],
    ["https://example.com/careers/?utm_source=x&utm_medium=y&team=eng", "https://example.com/careers?team=eng"],
    ["https://boards.greenhouse.io/acme/jobs/4567?gh_jid=4567", "https://boards.greenhouse.io/acme/jobs/4567"],
    ["https://acme.com/careers?gh_jid=4567", "https://acme.com/careers?gh_jid=4567"],
    ["https://acme.com/", "https://acme.com"],
    ["https://acme.com/jobs?ref=hn&source=x&src=y&gh_src=z", "https://acme.com/jobs"],
  ])("%s → %s", (input, expected) => expect(normalizeUrl(input)).toBe(expected));

  it("resolves relative URLs against a base", () => {
    expect(normalizeUrl("/jobs/42", "https://acme.com/careers")).toBe("https://acme.com/jobs/42");
  });

  it("rejects non-http schemes", () => {
    expect(() => normalizeUrl("mailto:jobs@acme.com")).toThrow();
  });
});

describe("detectWorkplace", () => {
  it.each([
    [{ title: "SWE", workplaceHint: "OnSite", location: "Remote" }, "onsite"],
    [{ title: "SWE", workplaceHint: "Remote" }, "remote"],
    [{ title: "SWE", isRemote: true, location: "Berlin" }, "remote"],
    [{ title: "SWE", location: "Warsaw (Hybrid)" }, "hybrid"],
    [{ title: "SWE", location: "Remote - Europe" }, "remote"],
    [{ title: "SWE", location: "London, On-site" }, "onsite"],
    [{ title: "Remote Software Engineer", location: "" }, "remote"],
    [{ title: "SWE", location: "Berlin" }, "unknown"],
    [{ title: "SWE", workplaceHint: "unspecified", location: "Berlin" }, "unknown"],
  ] as const)("%j → %s", (job, expected) => expect(detectWorkplace(job)).toBe(expected));
});

describe("jobKey", () => {
  it("uses the external id when present, else a URL hash", () => {
    expect(jobKey("ashby", "elevenlabs", "abc-123", "https://x.com/1")).toBe("ashby:elevenlabs:abc-123");
    expect(jobKey("html", "railway", undefined, "https://railway.com/careers/1")).toMatch(/^url:[0-9a-f]{16}$/);
    expect(jobKey("html", "railway", "  ", "https://a.com")).toBe(jobKey("json", "other", undefined, "https://a.com"));
  });
});

describe("normalizeJobs", () => {
  const ctx = { sourceId: "acme", adapter: "lever" as const, ownerName: "Acme" };

  it("normalizes, dedupes by key and reports dropped items", () => {
    const { jobs, dropped } = normalizeJobs(
      [
        { externalId: "1", title: "Backend Engineer (m/f/d)", url: "https://jobs.lever.co/acme/1?lever-source=x", location: " Remote ,  EU " },
        { externalId: "1", title: "Backend Engineer", url: "https://jobs.lever.co/acme/1" },
        { externalId: "2", title: "   ", url: "https://jobs.lever.co/acme/2" },
        { externalId: "3", title: "Frontend Engineer", url: "not a url" },
        { externalId: "4", title: "Platform Engineer", url: "https://jobs.lever.co/acme/4", company: "Acme Robotics", workplaceHint: "hybrid" },
      ],
      ctx,
    );
    expect(jobs.map((j) => [j.key, j.title, j.url, j.workplace, j.companyName, j.location])).toEqual([
      ["lever:acme:1", "Backend Engineer", "https://jobs.lever.co/acme/1", "remote", "Acme", "Remote , EU"],
      ["lever:acme:4", "Platform Engineer", "https://jobs.lever.co/acme/4", "hybrid", "Acme Robotics", undefined],
    ]);
    expect(jobs[0]).not.toHaveProperty("workplaceHint");
    expect(dropped.map((d) => d.reason)).toEqual(["duplicate", "empty-title", "invalid-url"]);
  });

  it("truncates descriptions to 8,000 characters", () => {
    const { jobs } = normalizeJobs([{ title: "Engineer", url: "https://a.com/1", descriptionText: "x".repeat(9000) }], ctx);
    expect(jobs[0]?.descriptionText).toHaveLength(8000);
  });
});
