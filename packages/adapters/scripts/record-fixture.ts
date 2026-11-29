// Record a live ATS response once, as a test fixture (CLAUDE.md: never invent response shapes).
//   pnpm --filter @job-radar/adapters fixture <adapter> <slug> [extra]
// [extra]: "eu" for lever/greenhouse; for workday the slug is "<tenant>.wd<N>/<site>" and extra the search text.
// Saves the raw body to test/fixtures/<adapter>/<file>.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHttpClient } from "../src/http/client";

interface Endpoint {
  url: string;
  /** JSON body → POST. */
  body?: unknown;
  /** Fixture file name (default: the slug). */
  file?: string;
}

const ENDPOINTS: Record<string, (slug: string, extra: string | undefined) => Endpoint> = {
  ashby: (s) => ({ url: `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true` }),
  lever: (s, x) => ({ url: `https://api.${x === "eu" ? "eu." : ""}lever.co/v0/postings/${s}?mode=json&limit=500` }),
  greenhouse: (s, x) => ({ url: `https://boards-api.${x === "eu" ? "eu." : ""}greenhouse.io/v1/boards/${s}/jobs?content=true` }),
  workable: (s) => ({ url: `https://apply.workable.com/api/v1/widget/accounts/${s}?details=true` }),
  workday: (s, x) => {
    const [host, site] = s.split("/");
    const tenant = host!.split(".")[0];
    return {
      url: `https://${host}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`,
      body: { appliedFacets: {}, limit: 20, offset: 0, searchText: x ?? "" },
      file: `${tenant}${x ? `-${x.replace(/W+/g, "-")}` : ""}`,
    };
  },
  smartrecruiters: (s) => ({ url: `https://api.smartrecruiters.com/v1/companies/${s}/postings?limit=100&offset=0` }),
  recruitee: (s) => ({ url: `https://${s}.recruitee.com/api/offers/` }),
  rippling: (s) => ({ url: `https://ats.rippling.com/api/v2/board/${s}/jobs?page=0&pageSize=50` }),
};

/** Response keys that hold the job list, per ATS. */
const LIST_KEYS = ["jobs", "jobPostings", "content", "offers", "items", "results"] as const;

const [adapter, slug, extra] = process.argv.slice(2);
const endpoint = adapter ? ENDPOINTS[adapter] : undefined;
if (!endpoint || !slug) {
  console.error(`usage: record-fixture <${Object.keys(ENDPOINTS).join("|")}> <slug> [extra]`);
  process.exit(1);
}

const ep = endpoint(slug, extra);
const url = ep.url;
const res = await createHttpClient().request(url, ep.body === undefined ? {} : { method: "POST", json: ep.body, headers: { Accept: "application/json" } });
console.log(`${res.status} ${url} (${res.text.length} bytes)`);
if (!res.ok) process.exit(1);

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures", adapter!, `${ep.file ?? slug}.json`);
mkdirSync(dirname(out), { recursive: true });
const { json, kept, total } = trimJobs(JSON.parse(res.text));
writeFileSync(out, JSON.stringify(json, null, 2) + "\n");
console.log(`saved ${out} (kept ${kept} of ${total} jobs)`);

/** Keep the first KEEP job objects unchanged so fixtures stay small but real. */
function trimJobs(body: unknown): { json: unknown; kept: number; total: number } {
  const KEEP = Number(process.env.FIXTURE_KEEP ?? 15);
  if (Array.isArray(body)) return { json: body.slice(0, KEEP), kept: Math.min(KEEP, body.length), total: body.length };
  if (body && typeof body === "object") {
    const key = LIST_KEYS.find((k) => Array.isArray((body as Record<string, unknown>)[k]));
    if (key) {
      const jobs = (body as Record<string, unknown[]>)[key]!;
      return { json: { ...body, [key]: jobs.slice(0, KEEP) }, kept: Math.min(KEEP, jobs.length), total: jobs.length };
    }
  }
  return { json: body, kept: 0, total: 0 };
}
