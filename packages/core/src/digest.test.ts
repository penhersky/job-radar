import { describe, expect, it } from "vitest";
import { buildDigest, formatDigestDate, isMondayIn, type DigestCandidate, type DigestInput } from "./digest";

let n = 0;
const cand = (p: Partial<DigestCandidate>): DigestCandidate => ({
  id: `j${++n}`,
  companyName: "Acme",
  companyId: null,
  interest: null,
  size: null,
  title: "Engineer",
  url: "https://x.com/1",
  location: null,
  filter: "pass",
  score: null,
  firstSeenAt: new Date("2026-11-20T00:00:00Z"),
  ...p,
});

const input = (p: Partial<DigestInput>): DigestInput => ({
  candidates: [],
  newlyBroken: [],
  now: new Date("2026-11-27T06:00:00Z"),
  timezone: "Europe/Kyiv",
  interestOrder: ["Interst", "Can be"],
  scoring: { enabled: false, minScoreToNotify: 60 },
  ...p,
});

describe("formatDigestDate", () => {
  it("uses the timezone", () => {
    expect(formatDigestDate(new Date("2026-11-27T23:30:00Z"), "Europe/Kyiv")).toBe("28 Nov");
    expect(formatDigestDate(new Date("2026-11-27T23:30:00Z"), "UTC")).toBe("27 Nov");
    expect(formatDigestDate(new Date("2026-11-27T12:00:00Z"), "Not/AZone")).toBe("27 Nov");
  });
});

describe("buildDigest", () => {
  it("is empty with nothing new and nothing broken", () => {
    const d = buildDigest(input({}));
    expect(d.isEmpty).toBe(true);
    expect(d.counts).toEqual({ matches: 0, toCheck: 0, broken: 0 });
  });

  it("groups by company, ordered by interest, then name; jobs by first seen", () => {
    const d = buildDigest(
      input({
        candidates: [
          cand({ companyName: "Zeta", companyId: "c3", interest: null, title: "Z1" }),
          cand({ companyName: "Beta", companyId: "c2", interest: "Can be", title: "B1" }),
          cand({ companyName: "Alpha", companyId: "c1", interest: "Can be", title: "A1" }),
          cand({ companyName: "Eleven", companyId: "c0", interest: "Interst", title: "late", firstSeenAt: new Date("2026-11-26T00:00:00Z") }),
          cand({ companyName: "Eleven", companyId: "c0", interest: "Interst", title: "early", firstSeenAt: new Date("2026-11-21T00:00:00Z") }),
        ],
      }),
    );
    expect(d.groups.map((g) => g.company)).toEqual(["Eleven", "Alpha", "Beta", "Zeta"]);
    expect(d.groups[0]!.jobs.map((j) => j.title)).toEqual(["early", "late"]);
    expect(d.counts.matches).toBe(5);
    expect(d.isEmpty).toBe(false);
  });

  it("puts review jobs in their own section", () => {
    const d = buildDigest(input({ candidates: [cand({ filter: "review", companyName: "Railway" }), cand({})] }));
    expect(d.review.map((r) => r.companyName)).toEqual(["Railway"]);
    expect(d.counts).toEqual({ matches: 1, toCheck: 1, broken: 0 });
  });

  it("with scoring on: orders by score and counts lower-scored jobs", () => {
    const d = buildDigest(
      input({
        scoring: { enabled: true, minScoreToNotify: 60 },
        candidates: [
          cand({ id: "low", score: 40 }),
          cand({ id: "mid", score: 70 }),
          cand({ id: "top", score: 90 }),
          cand({ id: "none", score: null }),
        ],
      }),
    );
    expect(d.groups[0]!.jobs.map((j) => j.id)).toEqual(["top", "mid", "none"]);
    expect(d.lowerScored).toEqual({ count: 1, jobIds: ["low"] });
  });

  it("ignores scores while scoring is disabled", () => {
    const d = buildDigest(input({ candidates: [cand({ score: 10 })] }));
    expect(d.lowerScored.count).toBe(0);
    expect(d.counts.matches).toBe(1);
  });

  it("is not empty when a source broke", () => {
    const d = buildDigest(input({ newlyBroken: [{ sourceId: "truckerpath", ownerName: "Truckerpath", error: "http 403" }] }));
    expect(d.isEmpty).toBe(false);
    expect(d.counts.broken).toBe(1);
  });

  it("carries the Monday counts without making the digest non-empty; zeros → null", () => {
    const d = buildDigest(input({ weekly: { manual: 4, unconfigured: 7 } }));
    expect(d.weekly).toEqual({ manual: 4, unconfigured: 7 });
    expect(d.isEmpty).toBe(true);
    expect(buildDigest(input({ weekly: { manual: 0, unconfigured: 0 } })).weekly).toBeNull();
    expect(buildDigest(input({})).weekly).toBeNull();
  });
});

describe("isMondayIn", () => {
  it("uses the timezone: Sunday 23:30 UTC is already Monday in Kyiv", () => {
    const sunLate = new Date("2026-11-29T23:30:00Z"); // Sun in UTC, Mon 01:30 in Kyiv
    expect(isMondayIn(sunLate, "UTC")).toBe(false);
    expect(isMondayIn(sunLate, "Europe/Kyiv")).toBe(true);
    expect(isMondayIn(new Date("2026-11-30T12:00:00Z"), "Europe/Kyiv")).toBe(true);
    expect(isMondayIn(new Date("2026-12-01T12:00:00Z"), "Europe/Kyiv")).toBe(false);
    expect(isMondayIn(new Date("2026-11-30T12:00:00Z"), "Not/AZone")).toBe(true);
  });
});
