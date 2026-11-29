import { describe, expect, it } from "vitest";
import { checkConfigSafety } from "./safety";

const SRC = "https://careers.railway.com/jobs";

describe("checkConfigSafety", () => {
  it("accepts URLs on the source's registrable domain or a known job-board host", () => {
    expect(checkConfigSafety("html", { url: "https://railway.com/careers", fields: { title: { selector: "h3" } } }, SRC)).toEqual([]);
    expect(checkConfigSafety("json", { request: { url: "https://api.ashbyhq.com/x", headers: { Accept: "application/json" } } }, SRC)).toEqual([]);
  });

  it("rejects a foreign host with a clear message and path", () => {
    expect(checkConfigSafety("html", { url: "https://evil.example.org/jobs" }, SRC)).toEqual([
      { path: "url", message: 'host "evil.example.org" is not on the source\'s domain (railway.com) or a known job-board host' },
    ]);
  });

  it("rejects private, IP and non-http URLs", () => {
    const msgs = (url: string) => checkConfigSafety("json", { request: { url } }, SRC).map((i) => i.message);
    expect(msgs("http://localhost:3000/api")[0]).toMatch(/private host/);
    expect(msgs("http://169.254.169.254/latest")[0]).toMatch(/IP-address/);
    expect(msgs("http://[::1]/x")[0]).toMatch(/IP-address/);
    expect(msgs("file:///etc/passwd")[0]).toMatch(/only http/);
    expect(msgs("https://user:pw@railway.com/x")[0]).toMatch(/credentials/);
    expect(msgs("https://db.internal/x")[0]).toMatch(/private host/);
  });

  it("rejects credential headers, case-insensitively", () => {
    const issues = checkConfigSafety(
      "json",
      { request: { url: "https://railway.com/api", headers: { AUTHORIZATION: "Bearer x", Cookie: "a=b", "X-Api-Key": "k", Accept: "*/*" } } },
      SRC,
    );
    expect(issues.map((i) => i.path)).toEqual(["request.headers.AUTHORIZATION", "request.headers.Cookie", "request.headers.X-Api-Key"]);
  });

  it("ATS configs: plain slugs only", () => {
    expect(checkConfigSafety("ashby", { board: "elevenlabs" }, null)).toEqual([]);
    expect(checkConfigSafety("ashby", { board: "../../evil" }, null)).toEqual([
      { path: "board", message: '"board" must be a plain board slug (letters, digits, . _ -)' },
    ]);
    expect(checkConfigSafety("lever", { site: "acme?x=1", region: "eu" }, null)).toHaveLength(1);
  });

  it("workday: origin must be a myworkdayjobs host; tenant and site are slugs", () => {
    const ok = { origin: "https://insulet.wd5.myworkdayjobs.com", tenant: "insulet", site: "insuletcareers" };
    expect(checkConfigSafety("workday", ok, null)).toEqual([]);
    expect(checkConfigSafety("workday", { ...ok, origin: "https://evil.example.org" }, null).map((i) => i.path)).toEqual(["origin"]);
    expect(checkConfigSafety("workday", { ...ok, origin: "http://insulet.wd5.myworkdayjobs.com" }, null).map((i) => i.path)).toEqual(["origin"]);
    expect(checkConfigSafety("workday", { ...ok, site: "../../x" }, null).map((i) => i.path)).toEqual(["site"]);
    expect(checkConfigSafety("rippling", { slug: "a/b" }, null).map((i) => i.path)).toEqual(["slug"]);
  });

  it("without a source URL only known job-board hosts pass", () => {
    expect(checkConfigSafety("html", { url: "https://jobs.lever.co/acme" }, null)).toEqual([]);
    expect(checkConfigSafety("html", { url: "https://acme.com/jobs" }, null)[0]?.message).toMatch(/no URL to compare/);
  });
});
