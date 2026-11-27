// Record a live ATS response once, as a test fixture (CLAUDE.md: never invent response shapes).
//   pnpm --filter @job-radar/adapters fixture <adapter> <slug> [eu]
// Saves the raw body to test/fixtures/<adapter>/<slug>.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHttpClient } from "../src/http/client";

const ENDPOINTS: Record<string, (slug: string, eu: boolean) => string> = {
  ashby: (s) => `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true`,
  lever: (s, eu) => `https://api.${eu ? "eu." : ""}lever.co/v0/postings/${s}?mode=json&limit=500`,
  greenhouse: (s, eu) => `https://boards-api.${eu ? "eu." : ""}greenhouse.io/v1/boards/${s}/jobs?content=true`,
};

const [adapter, slug, region] = process.argv.slice(2);
const endpoint = adapter ? ENDPOINTS[adapter] : undefined;
if (!endpoint || !slug) {
  console.error(`usage: record-fixture <${Object.keys(ENDPOINTS).join("|")}> <slug> [eu]`);
  process.exit(1);
}

const url = endpoint(slug, region === "eu");
const res = await createHttpClient().request(url);
console.log(`${res.status} ${url} (${res.text.length} bytes)`);
if (!res.ok) process.exit(1);

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures", adapter!, `${slug}.json`);
mkdirSync(dirname(out), { recursive: true });
const { json, kept, total } = trimJobs(JSON.parse(res.text));
writeFileSync(out, JSON.stringify(json, null, 2) + "\n");
console.log(`saved ${out} (kept ${kept} of ${total} jobs)`);

/** Keep the first KEEP job objects unchanged so fixtures stay small but real. */
function trimJobs(body: unknown): { json: unknown; kept: number; total: number } {
  const KEEP = Number(process.env.FIXTURE_KEEP ?? 15);
  if (Array.isArray(body)) return { json: body.slice(0, KEEP), kept: Math.min(KEEP, body.length), total: body.length };
  if (body && typeof body === "object" && Array.isArray((body as { jobs?: unknown }).jobs)) {
    const jobs = (body as { jobs: unknown[] }).jobs;
    return { json: { ...body, jobs: jobs.slice(0, KEEP) }, kept: Math.min(KEEP, jobs.length), total: jobs.length };
  }
  return { json: body, kept: 0, total: 0 };
}
