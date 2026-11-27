import { describe, expect, it } from "vitest";
import type { HttpClient } from "./http/client";
import { careerLinks, detectFromHtml, detectFromUrl, detectSource, siteOf, slugCandidates } from "./detect";
import { SourceError } from "./errors";
import type { AdapterRegistry } from "./registry";

describe("detectFromUrl (step 1)", () => {
  it.each([
    ["https://jobs.ashbyhq.com/elevenlabs", { adapter: "ashby", config: { board: "elevenlabs" } }],
    ["https://jobs.ashbyhq.com/Wynd-Labs/7f2e1c5a-0000/application?utm_source=x", { adapter: "ashby", config: { board: "Wynd-Labs" } }],
    ["https://api.ashbyhq.com/posting-api/job-board/supabase?includeCompensation=true", { adapter: "ashby", config: { board: "supabase" } }],
    ["https://jobs.lever.co/palantir/6ed76ce8", { adapter: "lever", config: { site: "palantir", region: "global" } }],
    ["https://jobs.eu.lever.co/acme", { adapter: "lever", config: { site: "acme", region: "eu" } }],
    ["https://api.lever.co/v0/postings/spotify?mode=json", { adapter: "lever", config: { site: "spotify", region: "global" } }],
    ["https://boards.greenhouse.io/gitlab", { adapter: "greenhouse", config: { token: "gitlab", region: "global" } }],
    ["https://job-boards.greenhouse.io/vercel/jobs/62318", { adapter: "greenhouse", config: { token: "vercel", region: "global" } }],
    ["https://boards.eu.greenhouse.io/acme", { adapter: "greenhouse", config: { token: "acme", region: "eu" } }],
    ["https://job-boards.eu.greenhouse.io/acme", { adapter: "greenhouse", config: { token: "acme", region: "eu" } }],
    ["https://boards.greenhouse.io/embed/job_board?for=railway&b=x", { adapter: "greenhouse", config: { token: "railway", region: "global" } }],
    ["https://boards-api.greenhouse.io/v1/boards/discord/jobs", { adapter: "greenhouse", config: { token: "discord", region: "global" } }],
    ["https://apply.workable.com/zyte/", { adapter: "workable", config: { account: "zyte" } }],
    ["https://zyte.workable.com", { adapter: "workable", config: { account: "zyte" } }],
    [
      "https://cvshealth.wd1.myworkdayjobs.com/en-US/CVS_Health_Careers/job/123",
      { adapter: "workday", config: { origin: "https://cvshealth.wd1.myworkdayjobs.com", tenant: "cvshealth", site: "CVS_Health_Careers" } },
    ],
    [
      "https://insulet.wd5.myworkdayjobs.com/insuletcareers",
      { adapter: "workday", config: { origin: "https://insulet.wd5.myworkdayjobs.com", tenant: "insulet", site: "insuletcareers" } },
    ],
    ["https://careers.smartrecruiters.com/Acme1", { adapter: "smartrecruiters", config: { companyId: "Acme1" } }],
    ["https://jobs.smartrecruiters.com/Acme1/744000", { adapter: "smartrecruiters", config: { companyId: "Acme1" } }],
    ["https://acme.recruitee.com/o/backend-engineer", { adapter: "recruitee", config: { company: "acme" } }],
    ["https://ats.rippling.com/dynamo-ai/jobs", { adapter: "rippling", config: { slug: "dynamo-ai" } }],
  ])("%s", (url, expected) => expect(detectFromUrl(url)).toEqual(expected));

  it.each([
    "https://elevenlabs.io/careers",
    "https://www.linkedin.com/company/acme",
    "https://jobs.ashbyhq.com/embed",
    "https://apply.workable.com/",
    "https://apply.workable.com/j/4E3A1B2C3D",
    "https://jobs.workable.com/view/wJc6xfXQf",
    "not a url",
  ])("no match: %s", (url) => expect(detectFromUrl(url)).toBeNull());
});

describe("detectFromHtml (step 2)", () => {
  it("finds an Ashby embed script", () => {
    const html = `<div id="ashby_embed"></div><script src="https://jobs.ashbyhq.com/elevenlabs/embed?version=2"></script>`;
    expect(detectFromHtml(html)[0]).toEqual({ adapter: "ashby", config: { board: "elevenlabs" } });
  });

  it("finds a Greenhouse board token in an inline script", () => {
    const html = `<script>Grnhse.Settings.boardToken = "railway";</script>`;
    expect(detectFromHtml(html)[0]).toEqual({ adapter: "greenhouse", config: { token: "railway", region: "global" } });
  });

  it("finds a Greenhouse embed iframe with &amp; in the URL", () => {
    const html = `<iframe src="https://boards.greenhouse.io/embed/job_board?for=resend&amp;b=https%3A%2F%2Fresend.com"></iframe>`;
    expect(detectFromHtml(html)[0]).toEqual({ adapter: "greenhouse", config: { token: "resend", region: "global" } });
  });

  it("finds API calls in bundled scripts and protocol-relative links", () => {
    expect(detectFromHtml(`fetch("https://api.lever.co/v0/postings/acme?mode=json")`)[0]?.adapter).toBe("lever");
    expect(detectFromHtml(`<a href="//jobs.lever.co/acme/123">Apply</a>`)[0]).toEqual({ adapter: "lever", config: { site: "acme", region: "global" } });
  });

  it("orders by frequency", () => {
    const html = `<a href="https://jobs.lever.co/old">x</a>` + `<a href="https://jobs.ashbyhq.com/new/1">a</a>`.repeat(3);
    expect(detectFromHtml(html).map((d) => d.adapter)).toEqual(["ashby", "lever"]);
  });

  it("returns nothing for a plain page", () => {
    expect(detectFromHtml(`<a href="https://twitter.com/acme">x</a><a href="/about">About</a>`)).toEqual([]);
  });
});

describe("careerLinks", () => {
  it("returns up to 3 same-site career-ish links", () => {
    const html = `
      <a href="/about">About</a>
      <a href="/careers">Careers</a>
      <a href="https://jobs.acme.com/open">Open roles</a>
      <a href="https://other.com/jobs">Jobs elsewhere</a>
      <a href="/company#join">Join us</a>
      <a href="/vacancies">Vacancies</a>`;
    expect(careerLinks(html, "https://www.acme.com/")).toEqual([
      "https://www.acme.com/careers",
      "https://jobs.acme.com/open",
      "https://www.acme.com/company",
    ]);
  });

  it("treats co.uk-style domains as one site", () => {
    expect(siteOf("careers.acme.co.uk")).toBe("acme.co.uk");
    expect(siteOf("www.acme.com")).toBe("acme.com");
  });
});

describe("detectSource", () => {
  const pages: Record<string, string> = {
    "https://acme.com/": `<a href="/careers">Careers</a>`,
    "https://acme.com/careers": `<script src="https://jobs.ashbyhq.com/acme/embed"></script>`,
    "https://beta.com/careers": `<a href="https://apply.workable.com/beta/">Jobs</a>`,
    "https://empty.com/": `<p>hello</p>`,
  };
  const http = {
    async getText(url: string) {
      const page = pages[url];
      if (page === undefined) throw new SourceError("http", `HTTP 404 from ${url}`, { status: 404 });
      return page;
    },
  } as unknown as HttpClient;

  const fakeAshby: AdapterRegistry = {
    ashby: {
      type: "ashby",
      configSchema: { safeParse: (c: unknown) => ({ success: true, data: c }) } as never,
      fetchJobs: async () => [{ title: "Engineer", url: "https://jobs.ashbyhq.com/acme/1" }],
    },
  };

  it("follows one level of career links and verifies", async () => {
    const r = await detectSource("https://acme.com/", { http, registry: fakeAshby });
    expect(r).toMatchObject({ via: "link", verified: true, jobCount: 1, detection: { adapter: "ashby", config: { board: "acme" } } });
  });

  it("reports detected adapters that aren't built yet without verifying", async () => {
    const r = await detectSource("https://beta.com/careers", { http, registry: fakeAshby });
    expect(r).toMatchObject({ via: "html", verified: false, detection: { adapter: "workable" } });
    expect(r.note).toMatch(/M4/);
  });

  it("returns null with a note when nothing is found or the page fails", async () => {
    expect(await detectSource("https://empty.com/", { http, registry: fakeAshby, guess: false })).toMatchObject({ detection: null, note: "no ATS markers found" });
    expect((await detectSource("https://gone.com/", { http, registry: fakeAshby, guess: false })).note).toMatch(/could not load page/);
  });

  it("guesses a board named after the company when the page shows no markers", async () => {
    const tried: string[] = [];
    const onlyRaya: AdapterRegistry = {
      ashby: {
        type: "ashby",
        configSchema: { safeParse: (c: unknown) => ({ success: true, data: c }) } as never,
        fetchJobs: async (c: { board: string }) => {
          tried.push(`ashby:${c.board}`);
          if (c.board !== "raya") throw new SourceError("http", "HTTP 404", { status: 404 });
          return [{ title: "Engineer", url: "https://jobs.ashbyhq.com/raya/1" }];
        },
      } as never,
    };
    const r = await detectSource("https://empty.com/", { http, registry: onlyRaya, ownerName: "Raya" });
    expect(tried).toEqual(["ashby:empty", "ashby:raya"]);
    expect(r).toMatchObject({ via: "guess", verified: true, detection: { adapter: "ashby", config: { board: "raya" } } });
    expect(r.note).toMatch(/guessed board name "raya"/);
  });

  it("never accepts a guessed board with 0 jobs", async () => {
    const empty: AdapterRegistry = {
      ashby: { type: "ashby", configSchema: { safeParse: (c: unknown) => ({ success: true, data: c }) } as never, fetchJobs: async () => [] },
    };
    expect((await detectSource("https://empty.com/", { http, registry: empty, ownerName: "Empty" })).detection).toBeNull();
  });

  it("detects from the URL alone without fetching the page", async () => {
    const r = await detectSource("https://jobs.ashbyhq.com/acme", { http, registry: fakeAshby });
    expect(r).toMatchObject({ via: "url", verified: true });
  });
});

describe("slugCandidates", () => {
  it.each([
    ["ElevenLabs", "https://elevenlabs.io/careers/positions", ["elevenlabs"]],
    ["Raya", "https://rayatheapp.com/careers", ["rayatheapp", "raya"]],
    ["Parity Technologies", "https://www.parity.io/careers", ["parity", "paritytechnologies"]],
    ["Acme Inc.", "https://careers.acme.co.uk/", ["acme"]],
    ["Fika Jobs", "https://careers.fikajobs.ai/jobs", ["fikajobs"]],
    ["Reedsy", "https://wellfound.com/company/reedsy/jobs", ["reedsy"]],
    ["SafetyWing", "https://safetywing.pinpointhq.com", ["safetywing"]],
  ])("%s %s", (name, url, expected) => expect(slugCandidates(name, url)).toEqual(expected));
});
