import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { compileFilters, filterJob, type FilterResult, type FilterSettings } from "./filter";
import type { Workplace } from "./types";

const profilePath = fileURLToPath(new URL("../../../config/profile.example.yaml", import.meta.url));
const settings = (parse(readFileSync(profilePath, "utf8")) as { filters: FilterSettings }).filters;
const f = compileFilters(settings);

type Case = [title: string, location: string, workplace: Workplace, expected: FilterResult, reason?: string];

// Required cases from docs/filtering-scoring.md and tasks/M1, plus realistic titles and locations.
const CASES: Case[] = [
  // remote and region restrictions
  ["Senior Full-Stack Engineer", "Remote", "remote", "pass", "remote"],
  ["Full Stack Engineer", "Remote (EMEA)", "unknown", "pass"],
  ["Software Engineer", "Remote (US)", "remote", "review", "remote-restricted:US"],
  ["Software Engineer", "Remote – US only", "remote", "reject", "location-rejected"],
  ["Backend Engineer", "Remote, US or Europe", "remote", "pass"],
  ["React Developer", "Remote - Canada", "remote", "review", "remote-restricted"],
  ["Software Engineer", "Remote, LATAM", "remote", "review"],
  ["Software Engineer", "Remote (UK only)", "remote", "review"],
  ["Software Engineer", "Remote - United States", "remote", "review"],
  ["Software Engineer", "US", "remote", "review"],
  ["Senior Frontend Engineer", "Remote - Worldwide (US preferred)", "remote", "pass"],
  ["Software Engineer", "Anywhere", "remote", "pass"],
  ["Staff Full-Stack Engineer (Next.js, TypeScript)", "Remote - Europe", "remote", "pass"],
  ["Senior Software Engineer, Support", "Remote", "remote", "pass"],
  ["TypeScript Engineer", "Remote", "remote", "pass"],
  ["Software Engineer (US only)", "Remote", "remote", "reject", "location-rejected"],
  // places
  ["Frontend Engineer", "Hybrid, Warsaw", "hybrid", "pass", "city:Warsaw"],
  ["Senior Backend Engineer (Node.js)", "Kyiv, Ukraine", "onsite", "pass", "location-accepted"],
  ["Full Stack Developer", "Lviv", "unknown", "pass"],
  ["Backend Developer", "Poland (Hybrid)", "hybrid", "pass"],
  ["Software Engineer", "Kraków, Poland", "onsite", "pass"],
  ["Senior Software Engineer", "Europe", "unknown", "pass"],
  ["Founding Engineer", "San Francisco, CA", "onsite", "reject", "onsite-not-allowed"],
  ["Platform Engineer", "Berlin, Germany", "onsite", "reject"],
  ["Software Engineer", "New York, NY (Hybrid)", "hybrid", "reject"],
  ["Product Engineer", "", "unknown", "review", "location-missing"],
  ["AI Engineer", "London", "unknown", "review", "location-unclear:London"],
  // titles
  ["Engineering Manager", "Remote", "remote", "reject", "title-excluded"],
  ["Junior Frontend Developer", "Remote", "remote", "reject", "title-excluded"],
  ["Software Engineering Intern", "Remote", "remote", "reject"],
  ["iOS Engineer", "Remote", "remote", "reject", "title-excluded"],
  ["Product Designer", "Remote", "remote", "reject", "title-excluded"],
  ["Head of Engineering", "Remote", "remote", "reject", "title-excluded"],
  ["QA Engineer", "Remote", "remote", "reject"],
  ["Account Executive", "Remote", "remote", "reject"],
  ["Sales Engineer", "Remote", "remote", "reject", "title-excluded"],
  ["Data Scientist", "Remote", "remote", "reject", "title-not-matching"],
  ["Founding Engineer", "Remote", "remote", "pass"],
];

describe("filterJob (config/profile.example.yaml)", () => {
  it("has at least 30 cases", () => expect(CASES.length).toBeGreaterThanOrEqual(30));

  it.each(CASES)("%s @ %s (%s) → %s", (title, location, workplace, expected, reason) => {
    const out = filterJob({ title, location, workplace }, f);
    expect(out.result, out.reasons.join(", ")).toBe(expected);
    if (reason) expect(out.reasons.join(" | ")).toContain(reason);
  });
});

describe("compileFilters", () => {
  it("throws on an invalid regex", () => {
    expect(() => compileFilters({ ...settings, titles: { include: ["(oops"], exclude: [] } })).toThrow();
  });

  it("matches allowed cities on word boundaries, including non-ASCII", () => {
    const g = compileFilters({ ...settings, location: { ...settings.location, allowCities: ["Kraków"] } });
    expect(filterJob({ title: "Software Engineer", location: "Hybrid - Kraków", workplace: "hybrid" }, g).result).toBe("pass");
    expect(filterJob({ title: "Software Engineer", location: "Hybrid - Krakówville", workplace: "hybrid" }, g).result).toBe("reject");
  });
});
