import { describe, expect, it } from "vitest";
import { cellUrl, isLinkedIn, jobLinkOf, mapStatus, parseBool, parseSheetDate } from "./values";

const c = (text: string, extra: Partial<{ hyperlink: string; date: Date; bool: boolean }> = {}) => ({ text, ...extra });

describe("parseSheetDate", () => {
  it.each([
    [c("05.11.2026"), "2026-11-05"],
    [c("5.1.2026"), "2026-01-05"],
    [c("05/11/2026"), "2026-11-05"],
    [c("05.11.26"), "2026-11-05"],
    [c("2026-11-05"), "2026-11-05"],
    [c("Nov 5", { date: new Date(Date.UTC(2026, 10, 5)) }), "2026-11-05"],
    [c("31.02.2026"), null],
    [c("soon"), null],
    [c(""), null],
  ])("%j → %s", (cell, expected) => expect(parseSheetDate(cell)).toBe(expected));
});

describe("parseBool", () => {
  it.each([
    [c("TRUE"), true],
    [c("yes"), true],
    [c("x"), true],
    [c("FALSE"), false],
    [c(""), false],
    [c("", { bool: true }), true],
  ])("%j → %s", (cell, expected) => expect(parseBool(cell)).toBe(expected));
});

describe("cellUrl", () => {
  it("prefers the hyperlink behind the display text", () => {
    expect(cellUrl(c("Career page", { hyperlink: "https://jobs.ashbyhq.com/elevenlabs" }))).toBe("https://jobs.ashbyhq.com/elevenlabs");
  });
  it("accepts URL-like text and adds https://", () => {
    expect(cellUrl(c("www.supabase.com/careers"))).toBe("https://www.supabase.com/careers");
    expect(cellUrl(c("railway.com"))).toBe("https://railway.com");
    expect(cellUrl(c("https://acme.com/"))).toBe("https://acme.com");
  });
  it("returns null for plain words", () => {
    expect(cellUrl(c("Company site"))).toBeNull();
    expect(cellUrl(c(""))).toBeNull();
  });
  it("normalizes job links (drops tracking params)", () => {
    expect(jobLinkOf(c("apply", { hyperlink: "https://jobs.lever.co/acme/1?lever-source=LinkedIn" }))).toBe("https://jobs.lever.co/acme/1");
  });
  it("recognizes LinkedIn URLs", () => {
    expect(isLinkedIn("https://www.linkedin.com/company/acme/jobs")).toBe(true);
    expect(isLinkedIn("https://acme.com/linkedin")).toBe(false);
  });
});

describe("mapStatus", () => {
  it.each([
    ["", "applied", true],
    [null, "applied", true],
    ["skiped", "skipped", true],
    ["Rejected", "rejected", true],
    ["Tech interview", "tech_interview", true],
    ["test_task", "test_task", true],
    ["Offer", "offer", true],
    ["ghosted", "applied", false],
  ] as const)("%j → %s", (raw, status, known) => expect(mapStatus(raw)).toEqual({ status, known }));
});
