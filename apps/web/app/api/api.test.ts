import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ensureOwnerSource, insertNewJobs, insertRunSourceResults, saveSourceConfig, startRun, upsertApplication, upsertCompanyByName, type Db } from "@job-radar/db";
import { seedSettings } from "@job-radar/db/seed-settings";
import { createTestDb, testDatabaseUrl, type TestDb } from "@job-radar/db/testing";
import { searchParamsToObject } from "@/lib/server/route";
import { GET as getApplications } from "./applications/route";
import { GET as getCompanies } from "./companies/route";
import { GET as getCompany } from "./companies/[id]/route";
import { GET as getJobs } from "./jobs/route";
import { GET as getJob } from "./jobs/[id]/route";
import { GET as getRuns } from "./runs/route";
import { GET as getRun } from "./runs/[id]/route";
import { GET as getSettings } from "./settings/route";
import { GET as getSources } from "./sources/route";
import { GET as getSource } from "./sources/[id]/route";

// Auth: a fake Supabase session (the real allowlist check still runs).
const session = vi.hoisted(() => ({ email: "me@example.com" as string | null }));
vi.mock("@/lib/supabase/server", () => ({ getSessionEmail: async () => session.email }));
process.env.ALLOWED_EMAILS = "me@example.com";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: Handler, path: string, params: Record<string, string> = {}) {
  const res = await handler(new Request(`http://localhost${path}`), { params: Promise.resolve(params) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> & { items?: Record<string, unknown>[] } };
}

describe("searchParamsToObject", () => {
  it("turns repeated keys and comma lists into arrays", () => {
    expect(searchParamsToObject(new URLSearchParams("triage=new&triage=later&q=react&status=ok,broken"))).toEqual({
      triage: ["new", "later"],
      q: "react",
      status: ["ok", "broken"],
    });
  });
});

describe.skipIf(!testDatabaseUrl())("data API routes (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  let companyId: string;
  let jobId: string;
  let runId: string;

  beforeAll(async () => {
    t = await createTestDb();
    process.env.DATABASE_URL = t.url; // lib/server/db.ts connects lazily on first request
    const db: Db = t.db;
    await seedSettings(db);
    companyId = (await upsertCompanyByName(db, { name: "Acme", interest: "Interst", size: "Small (12-40)" })).id;
    await ensureOwnerSource(db, { ownerType: "company", ownerId: companyId, ownerName: "Acme", url: "https://jobs.lever.co/acme", status: "unconfigured" });
    await saveSourceConfig(db, "acme", "lever", { site: "acme", region: "global" }, "detect");
    const now = new Date("2026-11-27T05:23:00Z");
    const job = (key: string, title: string, filter: "pass" | "review") => ({
      job: { key, sourceId: "acme", title, url: `https://jobs.lever.co/acme/${key}`, companyName: "Acme", workplace: "remote" as const, location: "Remote" },
      companyId,
      filter,
      filterReason: "remote",
    });
    await insertNewJobs(db, [job("1", "Backend Engineer", "pass"), job("2", "Frontend Engineer", "review"), job("3", "Full-Stack Engineer", "pass")], now);
    runId = await startRun(db, { trigger: "local", now });
    await insertRunSourceResults(db, runId, [{ sourceId: "acme", ok: true, jobCount: 3, newCount: 3, durationMs: 100 }]);
    await upsertApplication(db, { appliedOn: "2026-11-01", companyId, companyName: "Acme", position: "Backend Engineer", status: "applied", needFollowUp: true });
  }, 60_000);

  afterAll(async () => {
    const g = globalThis as unknown as { jobRadarDb?: Db };
    await g.jobRadarDb?.$client.end({ timeout: 5 });
    g.jobRadarDb = undefined;
    await t?.cleanup();
  });

  it("GET /api/companies lists companies with source chips and counts", async () => {
    const { status, body } = await call(getCompanies, "/api/companies");
    expect(status).toBe(200);
    expect(body.items).toEqual([
      expect.objectContaining({ name: "Acme", openJobs: 3, applications: 1, sources: [{ id: "acme", status: "ok", adapter: "lever" }] }),
    ]);
  });

  it("GET /api/companies/:id returns detail, 404 for unknown or malformed ids", async () => {
    const ok = await call(getCompany, `/api/companies/${companyId}`, { id: companyId });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ company: { name: "Acme" }, jobs: { open: 3, closed: 0 } });
    expect((await call(getCompany, "/api/companies/x", { id: "00000000-0000-4000-8000-000000000000" })).status).toBe(404);
    expect((await call(getCompany, "/api/companies/nope", { id: "nope" })).status).toBe(404);
  });

  it("GET /api/jobs filters, sorts and paginates", async () => {
    const all = await call(getJobs, "/api/jobs");
    expect(all.body).toMatchObject({ total: 3, page: 1, pageSize: 50 });
    const review = await call(getJobs, "/api/jobs?filter=review");
    expect(review.body.items?.map((j) => j.title)).toEqual(["Frontend Engineer"]);
    const search = await call(getJobs, "/api/jobs?q=stack&sort=company");
    expect(search.body.items?.map((j) => j.title)).toEqual(["Full-Stack Engineer"]);
    const paged = await call(getJobs, "/api/jobs?pageSize=2&page=2");
    expect(paged.body).toMatchObject({ total: 3, page: 2 });
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.items?.[0]).toMatchObject({ interest: "Interst", firstSeenAt: "2026-11-27T05:23:00.000Z" });
    jobId = String(all.body.items?.[0]?.id);
  });

  it("GET /api/jobs rejects invalid or unknown query params with 400", async () => {
    expect((await call(getJobs, "/api/jobs?pageSize=1000")).status).toBe(400);
    expect((await call(getJobs, "/api/jobs?state=maybe")).status).toBe(400);
    const unknown = await call(getJobs, "/api/jobs?hack=1");
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toBe("invalid query");
  });

  it("GET /api/jobs/:id returns the full job", async () => {
    const r = await call(getJob, `/api/jobs/${jobId}`, { id: jobId });
    expect(r.status).toBe(200);
    expect(r.body).toHaveProperty("descriptionText");
  });

  it("GET /api/sources and /api/sources/:id (with health history)", async () => {
    const list = await call(getSources, "/api/sources?status=ok");
    expect(list.body.items).toEqual([expect.objectContaining({ id: "acme", ownerName: "Acme", adapter: "lever" })]);
    expect((await call(getSources, "/api/sources?status=broken")).body.items).toEqual([]);
    const detail = await call(getSource, "/api/sources/acme", { id: "acme" });
    expect(detail.body).toMatchObject({ source: { adapterConfig: { site: "acme" } }, history: [{ ok: true, jobCount: 3 }] });
    expect((await call(getSource, "/api/sources/zzz", { id: "zzz" })).status).toBe(404);
  });

  it("GET /api/runs and /api/runs/:id", async () => {
    expect((await call(getRuns, "/api/runs")).body.items).toHaveLength(1);
    const r = await call(getRun, `/api/runs/${runId}`, { id: runId });
    expect(r.body).toMatchObject({ run: { trigger: "local" }, results: [{ sourceId: "acme", ownerName: "Acme" }] });
  });

  it("GET /api/applications filters by follow-up", async () => {
    expect((await call(getApplications, "/api/applications?needFollowUp=true")).body.items).toHaveLength(1);
    expect((await call(getApplications, "/api/applications?needFollowUp=false")).body.items).toHaveLength(0);
  });

  it("GET /api/settings returns profile and candidate", async () => {
    const r = await call(getSettings, "/api/settings");
    expect(r.body).toMatchObject({ profile: { fetch: { concurrency: 4 } }, candidate: { markdown: expect.any(String) } });
  });

  it("every data route answers 401 without a session, or for a disallowed account", async () => {
    const routes: [Handler, string, Record<string, string>][] = [
      [getCompanies, "/api/companies", {}],
      [getCompany, `/api/companies/${companyId}`, { id: companyId }],
      [getSources, "/api/sources", {}],
      [getSource, "/api/sources/acme", { id: "acme" }],
      [getJobs, "/api/jobs", {}],
      [getJob, `/api/jobs/${jobId}`, { id: jobId }],
      [getRuns, "/api/runs", {}],
      [getRun, `/api/runs/${runId}`, { id: runId }],
      [getApplications, "/api/applications", {}],
      [getSettings, "/api/settings", {}],
    ];
    try {
      for (const email of [null, "intruder@example.com"]) {
        session.email = email;
        for (const [handler, path, params] of routes) {
          const res = await handler(new Request(`http://localhost${path}`), { params: Promise.resolve(params) });
          expect(res.status, `${path} as ${email}`).toBe(401);
          expect(res.headers.get("cache-control")).toContain("no-store");
        }
      }
    } finally {
      session.email = "me@example.com";
    }
  });
});
