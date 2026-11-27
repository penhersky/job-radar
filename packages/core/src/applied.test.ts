import { describe, expect, it } from "vitest";
import { appliedLinkKey, matchApplied, type AppliedApplicationRef, type AppliedJobRef } from "./applied";

const job = (id: string, url: string, companyName = "Acme", title = "Software Engineer"): AppliedJobRef => ({ id, url, companyName, title });
const app = (id: string, p: Partial<AppliedApplicationRef> = {}): AppliedApplicationRef => ({
  id,
  jobLink: null,
  companyName: "Other",
  position: "Something",
  jobId: null,
  ...p,
});

describe("appliedLinkKey", () => {
  it("normalizes and drops apply-page suffixes", () => {
    expect(appliedLinkKey("https://jobs.ashbyhq.com/Acme/abc/application?utm_source=x")).toBe("https://jobs.ashbyhq.com/acme/abc");
    expect(appliedLinkKey("https://jobs.lever.co/acme/123/apply/")).toBe("https://jobs.lever.co/acme/123");
    expect(appliedLinkKey(null)).toBeNull();
    expect(appliedLinkKey("not a url")).toBeNull();
  });
});

describe("matchApplied", () => {
  it("matches by link, including the apply page", () => {
    const m = matchApplied([job("j1", "https://jobs.lever.co/acme/123")], [app("a1", { jobLink: "https://jobs.lever.co/acme/123/apply" })]);
    expect(m).toEqual([{ jobId: "j1", applicationId: "a1" }]);
  });

  it("falls back to company + normalized title, case-insensitive", () => {
    const m = matchApplied(
      [job("j1", "https://x.com/1", "ElevenLabs", "Full-Stack Engineer")],
      [app("a1", { companyName: "elevenlabs ", position: "Full-Stack Engineer (m/f/d)" })],
    );
    expect(m).toEqual([{ jobId: "j1", applicationId: "a1" }]);
  });

  it("does not match a different title at the same company", () => {
    expect(matchApplied([job("j1", "https://x.com/1")], [app("a1", { companyName: "Acme", position: "Designer" })])).toEqual([]);
  });

  it("marks applied without relinking an application that already has a job", () => {
    const m = matchApplied([job("j1", "https://x.com/1")], [app("a1", { jobLink: "https://x.com/1", jobId: "j0" })]);
    expect(m).toEqual([{ jobId: "j1", applicationId: null }]);
  });

  it("links one application per job and one job per application", () => {
    const apps = [app("a1", { jobLink: "https://x.com/1" }), app("a2", { jobLink: "https://x.com/1" })];
    // Two jobs with the same company+title, one application by name.
    const m = matchApplied([job("j1", "https://x.com/1"), job("j2", "https://y.com/2")], [...apps, app("a3", { companyName: "Acme", position: "Software Engineer" })]);
    expect(m).toEqual([
      { jobId: "j1", applicationId: "a1" },
      { jobId: "j2", applicationId: "a3" },
    ]);
  });
});
