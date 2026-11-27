import { describe, expect, it } from "vitest";
import { diffJobs } from "./diff";
import type { NormalizedJob, StoredJobLite } from "./types";

const job = (key: string, sourceId = "a", title = `Job ${key}`): NormalizedJob => ({
  key,
  sourceId,
  title,
  url: `https://x.com/${key}`,
  companyName: "X",
  workplace: "remote",
  location: "Remote",
});

const stored = (key: string, over: Partial<StoredJobLite> = {}): StoredJobLite => ({
  key,
  sourceId: "a",
  state: "open",
  missedRuns: 0,
  title: `Job ${key}`,
  location: "Remote",
  ...over,
});

const keys = (xs: { key: string }[]) => xs.map((x) => x.key);

describe("diffJobs", () => {
  it("splits new and seen jobs and refreshes title/location", () => {
    const d = diffJobs([stored("1")], [job("1", "a", "Job 1 (renamed)"), job("2")], new Set(["a"]));
    expect(keys(d.newJobs)).toEqual(["2"]);
    expect(d.seen).toEqual([{ key: "1", title: "Job 1 (renamed)", location: "Remote" }]);
    expect(d.missing).toEqual([]);
    expect(d.closed).toEqual([]);
  });

  it("closes a job missing from a trusted source after 2 runs", () => {
    const run1 = diffJobs([stored("1"), stored("2")], [job("1")], new Set(["a"]));
    expect(run1.missing).toEqual([{ key: "2", missedRuns: 1 }]);
    expect(run1.closed).toEqual([]);

    const run2 = diffJobs([stored("1"), stored("2", { missedRuns: 1 })], [job("1")], new Set(["a"]));
    expect(run2.missing).toEqual([]);
    expect(run2.closed).toEqual([{ key: "2", missedRuns: 2 }]);
  });

  it("never touches jobs of untrusted sources", () => {
    const d = diffJobs([stored("1"), stored("9", { sourceId: "b", missedRuns: 1 })], [job("1")], new Set(["a"]));
    expect(d.missing).toEqual([]);
    expect(d.closed).toEqual([]);
  });

  it("reopens a closed job that reappears (not new, so no re-notification)", () => {
    const d = diffJobs([stored("1", { state: "closed", missedRuns: 2 })], [job("1")], new Set(["a"]));
    expect(keys(d.reopened)).toEqual(["1"]);
    expect(d.newJobs).toEqual([]);
    expect(d.seen).toEqual([]);
  });

  it("ignores already-closed jobs that stay absent", () => {
    const d = diffJobs([stored("1", { state: "closed", missedRuns: 2 })], [], new Set(["a"]));
    expect(d).toEqual({ newJobs: [], seen: [], reopened: [], missing: [], closed: [] });
  });
});
