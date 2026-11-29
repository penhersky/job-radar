/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies are checked by the assertions */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BrowserConfig, checkConfigSafety, defaultRegistry } from "@job-radar/adapters";
import { ConfigEnvelope } from "@job-radar/config";
import type { AdapterType } from "@job-radar/core";
import { ensureOwnerSource, insertNewJobs, schema, upsertCompanyByName, type Db } from "@job-radar/db";
import { seedSettings } from "@job-radar/db/seed-settings";
import { createTestDb, testDatabaseUrl, type TestDb } from "@job-radar/db/testing";
import { DELETE as undoApplication, GET as getApplication, PATCH as patchApplication } from "./applications/[id]/route";
import { POST as createApplication } from "./applications/route";
import { POST as configBatch } from "./config/batch/route";
import { GET as configSchema } from "./config/schema/route";
import { GET as configSources } from "./config/sources/route";
import { PATCH as patchCompany } from "./companies/[id]/route";
import { POST as createCompany } from "./companies/route";
import { PATCH as patchJob } from "./jobs/[id]/route";
import { POST as bulkTriage } from "./jobs/triage/route";
import { POST as postConfig } from "./sources/[id]/config/route";
import { POST as detect } from "./sources/[id]/detect/route";
import { PATCH as patchSource } from "./sources/[id]/route";
import { POST as testSource } from "./sources/[id]/test/route";
import { GET as exportApplications } from "./export/applications/route";
import { GET as exportJobs } from "./export/jobs/route";
import { PUT as putSetting } from "./settings/[key]/route";
import { GET as getSettings } from "./settings/route";
import { POST as telegramTest } from "./settings/telegram-test/route";
import { GET as getTask } from "./tasks/[id]/route";
import { GET as listTasks, POST as startTask } from "./tasks/route";

const session = vi.hoisted(() => ({ email: "me@example.com" as string | null }));
vi.mock("@/lib/supabase/server", () => ({ getSessionEmail: async () => session.email }));
process.env.ALLOWED_EMAILS = "me@example.com";

const ASHBY = readFileSync(fileURLToPath(new URL("../../../../packages/adapters/test/fixtures/ashby/elevenlabs.json", import.meta.url)), "utf8");
const TOKEN = "t".repeat(40);

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(handler: Handler, method: string, path: string, opts: { params?: Record<string, string>; body?: unknown; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`http://localhost${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
  });
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

/** Network stand-in: the Ashby board API answers with the recorded fixture; GitHub dispatch answers 204. */
const github = vi.hoisted(() => ({ calls: [] as { url: string; body: unknown }[], status: 204 }));
const telegram = vi.hoisted(() => ({ calls: [] as unknown[], ok: true }));
function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.ashbyhq.com/posting-api/job-board/elevenlabs")) {
    return Promise.resolve(new Response(ASHBY, { status: 200, headers: { "content-type": "application/json" } }));
  }
  if (url.startsWith("https://api.telegram.org/")) {
    telegram.calls.push(JSON.parse(String(init?.body)));
    return Promise.resolve(
      telegram.ok
        ? new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 })
        : new Response(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }), { status: 401 }),
    );
  }
  if (url.startsWith("https://api.github.com/")) {
    github.calls.push({ url, body: JSON.parse(String(init?.body)) });
    return Promise.resolve(new Response(github.status === 204 ? null : JSON.stringify({ message: "Bad credentials" }), { status: github.status }));
  }
  return Promise.resolve(new Response("not found", { status: 404 }));
}

describe.skipIf(!testDatabaseUrl())("write + inline + config API routes (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  let jobIds: string[] = [];
  let companyId: string;

  beforeAll(async () => {
    t = await createTestDb();
    process.env.DATABASE_URL = t.url;
    const db: Db = t.db;
    await seedSettings(db);
    companyId = (await upsertCompanyByName(db, { name: "ElevenLabs", careerUrl: "https://jobs.ashbyhq.com/elevenlabs" })).id;
    await ensureOwnerSource(db, { ownerType: "company", ownerId: companyId, ownerName: "ElevenLabs", url: "https://jobs.ashbyhq.com/elevenlabs", status: "unconfigured" });
    const job = (key: string) => ({
      job: { key, sourceId: "elevenlabs", title: `Engineer ${key}`, url: `https://jobs.ashbyhq.com/elevenlabs/${key}`, companyName: "ElevenLabs", workplace: "remote" as const },
      companyId,
      filter: "pass" as const,
      filterReason: "remote",
    });
    await insertNewJobs(db, ["1", "2", "3"].map(job), new Date("2026-11-27T05:23:00Z"));
    jobIds = (await db.select({ id: schema.jobs.id }).from(schema.jobs)).map((r) => r.id);
    vi.stubGlobal("fetch", vi.fn(fakeFetch));
  }, 60_000);

  afterEach(() => {
    session.email = "me@example.com";
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    const g = globalThis as unknown as { jobRadarDb?: Db };
    await g.jobRadarDb?.$client.end({ timeout: 5 });
    g.jobRadarDb = undefined;
    await t?.cleanup();
  });

  it("PATCH /api/jobs/:id: triage + notes; 400 on a bad body; 404 for unknown", async () => {
    const ok = await call(patchJob, "PATCH", `/api/jobs/${jobIds[0]}`, { params: { id: jobIds[0]! }, body: { triage: "later", notes: "visa?" } });
    expect(ok).toEqual({ status: 200, body: { ok: true } });
    const row = (await t.db.select().from(schema.jobs)).find((r) => r.id === jobIds[0]!);
    expect(row).toMatchObject({ triage: "later", notes: "visa?" });
    expect((await call(patchJob, "PATCH", "/api/jobs/x", { params: { id: jobIds[0]! }, body: { triage: "maybe" } })).status).toBe(400);
    expect((await call(patchJob, "PATCH", "/api/jobs/x", { params: { id: jobIds[0]! }, body: {} })).status).toBe(400);
    expect((await call(patchJob, "PATCH", "/api/jobs/x", { params: { id: jobIds[0]! }, body: "{oops" })).body.error).toBe("invalid JSON body");
    expect((await call(patchJob, "PATCH", "/api/jobs/x", { params: { id: "00000000-0000-4000-8000-000000000000" }, body: { triage: "skip" } })).status).toBe(404);
  });

  it("POST /api/jobs/triage sets many at once", async () => {
    expect(await call(bulkTriage, "POST", "/api/jobs/triage", { body: { ids: jobIds, triage: "new" } })).toEqual({ status: 200, body: { updated: 3 } });
  });

  it("Apply → 201 draft application; again → 409; undo → back in the inbox", async () => {
    const created = await call(createApplication, "POST", "/api/applications", { body: { jobId: jobIds[1] } });
    expect(created.status).toBe(201);
    expect((await call(createApplication, "POST", "/api/applications", { body: { jobId: jobIds[1] } })).status).toBe(409);
    const undo = await call(undoApplication, "DELETE", `/api/applications/${created.body.id}`, { params: { id: created.body.id } });
    expect(undo).toEqual({ status: 200, body: { jobId: jobIds[1] } });
    const job = (await t.db.select().from(schema.jobs)).find((r) => r.id === jobIds[1]!);
    expect(job).toMatchObject({ triage: "new", applied: false });
  });

  it("manual application: create (201, company linked by name), get, patch; 400 on bad fields; 404 for unknown", async () => {
    const created = await call(createApplication, "POST", "/api/applications", {
      body: { companyName: "elevenlabs", position: "Platform Engineer", appliedOn: "2026-11-20", jobLink: "https://www.linkedin.com/jobs/view/1/" },
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const got = await call(getApplication, "GET", `/api/applications/${id}`, { params: { id } });
    expect(got.body).toMatchObject({ companyId, status: "applied", jobLink: "https://www.linkedin.com/jobs/view/1", needFollowUp: false });

    const patched = await call(patchApplication, "PATCH", "/x", { params: { id }, body: { status: "tech_interview", techInterviewDate: "2026-11-30", verdict: "" } });
    expect(patched).toEqual({ status: 200, body: { ok: true } });
    expect((await call(getApplication, "GET", "/x", { params: { id } })).body).toMatchObject({ status: "tech_interview", techInterviewDate: "2026-11-30", verdict: null });

    expect((await call(patchApplication, "PATCH", "/x", { params: { id }, body: { status: "hired" } })).status).toBe(400);
    expect((await call(patchApplication, "PATCH", "/x", { params: { id }, body: { hrCallDate: "30.11.2026" } })).status).toBe(400);
    expect((await call(patchApplication, "PATCH", "/x", { params: { id }, body: { extra: {} } })).status).toBe(400);
    expect((await call(patchApplication, "PATCH", "/x", { params: { id }, body: {} })).status).toBe(400);
    expect((await call(createApplication, "POST", "/api/applications", { body: { companyName: "X", position: "", appliedOn: "2026-11-20" } })).status).toBe(400);
    const unknown = "00000000-0000-4000-8000-000000000000";
    expect((await call(patchApplication, "PATCH", "/x", { params: { id: unknown }, body: { notes: "x" } })).status).toBe(404);
    expect((await call(getApplication, "GET", "/x", { params: { id: "nope" } })).status).toBe(404);
  });

  it("application routes answer 401 without a session", async () => {
    session.email = null;
    const id = "00000000-0000-4000-8000-000000000000";
    expect((await call(getApplication, "GET", "/x", { params: { id } })).status).toBe(401);
    expect((await call(patchApplication, "PATCH", "/x", { params: { id }, body: { notes: "x" } })).status).toBe(401);
    expect((await call(createApplication, "POST", "/api/applications", { body: { jobId: id } })).status).toBe(401);
  });

  it("PUT /api/settings/profile validates regexes, saves, and GET returns it with defaults", async () => {
    const before = (await call(getSettings, "GET", "/api/settings")).body.profile;
    expect(before.notify.enabled).toBe(true);
    const bad = structuredClone(before);
    bad.filters.titles.include.push("(unclosed");
    const r400 = await call(putSetting, "PUT", "/x", { params: { key: "profile" }, body: bad });
    expect(r400.status).toBe(400);
    expect(r400.body.issues).toEqual([expect.objectContaining({ path: `filters.titles.include.${before.filters.titles.include.length}`, message: expect.stringContaining("invalid regex") })]);

    const next = structuredClone(before);
    next.filters.titles.exclude = [...next.filters.titles.exclude, "\\bintern\\b"];
    next.notify.enabled = false;
    const ok = await call(putSetting, "PUT", "/x", { params: { key: "profile" }, body: next });
    expect(ok).toMatchObject({ status: 200, body: { ok: true, updatedAt: expect.any(String) } });
    const after = (await call(getSettings, "GET", "/api/settings")).body.profile;
    expect(after.filters.titles.exclude.at(-1)).toBe("\\bintern\\b");
    expect(after.notify.enabled).toBe(false);

    expect((await call(putSetting, "PUT", "/x", { params: { key: "candidate" }, body: { markdown: "# Me" } })).status).toBe(200);
    expect((await call(getSettings, "GET", "/api/settings")).body.candidate).toEqual({ markdown: "# Me" });
    expect((await call(putSetting, "PUT", "/x", { params: { key: "candidate" }, body: { md: 1 } })).status).toBe(400);
    expect((await call(putSetting, "PUT", "/x", { params: { key: "secrets" }, body: {} })).status).toBe(404);
    await call(putSetting, "PUT", "/x", { params: { key: "profile" }, body: before });
  });

  it("POST /api/settings/telegram-test: 503 without env, sends with it, 502 when Telegram refuses", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    expect((await call(telegramTest, "POST", "/x")).status).toBe(503);
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123456:abcdefghijklmnopqrstuvwxyz");
    vi.stubEnv("TELEGRAM_CHAT_ID", "42");
    expect(await call(telegramTest, "POST", "/x")).toEqual({ status: 200, body: { ok: true } });
    expect(telegram.calls.at(-1)).toMatchObject({ chat_id: "42", text: expect.stringContaining("Test message") });
    telegram.ok = false;
    const refused = await call(telegramTest, "POST", "/x");
    telegram.ok = true;
    expect(refused.status).toBe(502);
    expect(refused.body.error).not.toContain("abcdefghij");
    session.email = null;
    expect((await call(telegramTest, "POST", "/x")).status).toBe(401);
    expect((await call(putSetting, "PUT", "/x", { params: { key: "candidate" }, body: { markdown: "" } })).status).toBe(401);
  });

  it("CSV exports: BOM, quoted fields, Kyiv times, extra columns, filters; 401 without a session", async () => {
    const raw = async (handler: Handler, path: string) => {
      const res = await handler(new Request(`http://localhost${path}`), { params: Promise.resolve({}) });
      return { res, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer()) };
    };
    await t.db.insert(schema.applications).values({
      appliedOn: "2026-11-02",
      companyName: "Київ Labs, Inc",
      position: 'Dev "Senior"',
      status: "rejected",
      extra: { "Rejected on": "05.11.2026" },
    });
    const jobs = await raw(exportJobs, "/api/export/jobs");
    expect(jobs.res.status).toBe(200);
    expect(jobs.res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(jobs.res.headers.get("content-disposition")).toMatch(/^attachment; filename="jobs-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(jobs.res.headers.get("cache-control")).toContain("no-store");
    expect(jobs.text.startsWith("\uFEFF\"Company\",\"Title\"")).toBe(true);
    const jobLines = jobs.text.trim().split("\r\n");
    expect(jobLines).toHaveLength(1 + 3);
    expect(jobLines[1]).toContain('"2026-11-27 07:23"');

    const apps = await raw(exportApplications, "/api/export/applications?status=rejected");
    const appLines = apps.text.trim().split("\r\n");
    expect(appLines[0]!.endsWith('"Notes","Rejected on"')).toBe(true);
    expect(appLines).toHaveLength(2);
    expect(appLines[1]).toContain('"Київ Labs, Inc"');
    expect(appLines[1]).toContain('"Dev ""Senior"""');
    expect(appLines[1]).toContain('"05.11.2026"');
    expect((await raw(exportJobs, "/api/export/jobs?page=2")).res.status).toBe(400);

    session.email = null;
    expect((await raw(exportJobs, "/api/export/jobs")).res.status).toBe(401);
    expect((await raw(exportApplications, "/api/export/applications")).res.status).toBe(401);
  });

  it("companies: create (201, with source), duplicate (409), patch, bad URL (400)", async () => {
    const created = await call(createCompany, "POST", "/api/companies", { body: { name: "Railway", careerUrl: "https://railway.com/careers", interest: "Can be" } });
    expect(created).toMatchObject({ status: 201, body: { sourceId: "railway" } });
    expect((await call(createCompany, "POST", "/api/companies", { body: { name: "railway" } })).status).toBe(409);
    expect((await call(createCompany, "POST", "/api/companies", { body: { name: "X", careerUrl: "javascript:alert(1)" } })).status).toBe(400);
    const patched = await call(patchCompany, "PATCH", "/x", { params: { id: created.body.id }, body: { size: "Medium (40-100)", archived: true } });
    expect(patched.status).toBe(200);
  });

  it("PATCH /api/sources/:id marks manual with a reason", async () => {
    expect((await call(patchSource, "PATCH", "/x", { params: { id: "railway" }, body: { status: "manual", notes: "Notion page" } })).status).toBe(200);
    expect((await call(patchSource, "PATCH", "/x", { params: { id: "nope" }, body: { enabled: false } })).status).toBe(404);
  });

  it("detect: validate proposes the Ashby board with a job count; save stores it as detect", async () => {
    const validate = await call(detect, "POST", "/api/sources/elevenlabs/detect", { params: { id: "elevenlabs" } });
    expect(validate.body).toMatchObject({ detection: { adapter: "ashby", config: { board: "elevenlabs" } }, verified: true, saved: false });
    expect(validate.body.jobCount).toBeGreaterThan(0);
    const save = await call(detect, "POST", "/api/sources/elevenlabs/detect?mode=save", { params: { id: "elevenlabs" } });
    expect(save.body.saved).toBe(true);
    const src = (await t.db.select().from(schema.sources)).find((r) => r.id === "elevenlabs");
    expect(src).toMatchObject({ adapter: "ashby", configOrigin: "detect", status: "ok" });
  });

  it("test: runs the current config and previews with filter results", async () => {
    const r = await call(testSource, "POST", "/x", { params: { id: "elevenlabs" } });
    expect(r.body).toMatchObject({ ok: true, adapter: "ashby" });
    expect(r.body.preview.length).toBeGreaterThan(0);
    expect(r.body.preview[0]).toHaveProperty("filter");
    expect(r.body.matching.pass + r.body.matching.review + r.body.matching.reject).toBe(r.body.count);
    expect((await call(testSource, "POST", "/x", { params: { id: "railway" } })).status).toBe(400);
  });

  it("config API auth: no session and no token → 401; token unset → 503; wrong token → 401", async () => {
    session.email = null;
    const env = { version: 1, adapter: "ashby", config: { board: "elevenlabs" } };
    expect((await call(postConfig, "POST", "/x", { params: { id: "elevenlabs" }, body: env })).status).toBe(401);
    vi.stubEnv("CONFIG_API_TOKEN", "");
    expect((await call(postConfig, "POST", "/x", { params: { id: "elevenlabs" }, body: env, headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(503);
    vi.stubEnv("CONFIG_API_TOKEN", TOKEN);
    expect((await call(postConfig, "POST", "/x", { params: { id: "elevenlabs" }, body: env, headers: { authorization: "Bearer nope" } })).status).toBe(401);
    expect((await call(configSchema, "GET", "/api/config/schema")).status).toBe(401);
  });

  it("config API with the token: validate previews, a foreign host is rejected, save stores external + notes", async () => {
    session.email = null;
    vi.stubEnv("CONFIG_API_TOKEN", TOKEN);
    const auth = { authorization: `Bearer ${TOKEN}` };
    const v = await call(postConfig, "POST", "/x?mode=validate", { params: { id: "elevenlabs" }, body: { version: 1, adapter: "ashby", config: { board: "elevenlabs" } }, headers: auth });
    expect(v).toMatchObject({ status: 200, body: { ok: true, saved: false } });
    expect(v.body.preview.length).toBeGreaterThan(0);

    const foreign = await call(postConfig, "POST", "/x", { params: { id: "elevenlabs" }, body: { version: 1, adapter: "html", config: { url: "https://evil.example.org/jobs" } }, headers: auth });
    expect(foreign.body.ok).toBe(false);
    expect(foreign.body.errors[0].message).toMatch(/evil\.example\.org.*not on the source's domain/);

    const bad = await call(postConfig, "POST", "/x", { params: { id: "elevenlabs" }, body: { version: 1, adapter: "ashby", config: {} }, headers: auth });
    expect(bad.body).toMatchObject({ ok: false, errors: [{ path: "board" }] });

    const s = await call(postConfig, "POST", "/x?mode=save", { params: { id: "elevenlabs" }, body: { version: 1, adapter: "ashby", config: { board: "elevenlabs" }, notes: "from my tool" }, headers: auth });
    expect(s.body).toMatchObject({ ok: true, saved: true });
    const src = (await t.db.select().from(schema.sources)).find((r) => r.id === "elevenlabs");
    expect(src).toMatchObject({ configOrigin: "external", notes: "from my tool" });

    const batch = await call(configBatch, "POST", "/x?mode=validate", {
      body: { version: 1, items: [{ sourceId: "elevenlabs", adapter: "ashby", config: { board: "elevenlabs" } }, { sourceId: "ghost", adapter: "ashby", config: { board: "x" } }] },
      headers: auth,
    });
    expect(batch.body.results).toMatchObject([{ sourceId: "elevenlabs", ok: true }, { sourceId: "ghost", ok: false, errors: [{ message: "unknown source" }] }]);

    const sources = await call(configSources, "GET", "/api/config/sources?status=manual", { headers: auth });
    expect(sources.body).toEqual([expect.objectContaining({ id: "railway", status: "manual" })]);
  });

  it("GET /api/config/schema returns JSON Schemas for the envelope and every adapter", async () => {
    const r = await call(configSchema, "GET", "/api/config/schema");
    expect(r.status).toBe(200);
    expect(r.body.envelope).toMatchObject({ type: "object", required: expect.arrayContaining(["version", "adapter", "config"]) });
    const all = ["ashby", "lever", "greenhouse", "workable", "workday", "smartrecruiters", "recruitee", "rippling", "json", "html", "browser"];
    expect(Object.keys(r.body.adapters).sort()).toEqual([...all].sort());
    expect(r.body.adapters.ashby).toMatchObject({ type: "object", properties: { board: { type: "string" } } });
    expect(r.body.adapters.browser).toMatchObject({ required: expect.arrayContaining(["url", "waitForSelector", "itemSelector", "fields"]) });
    expect(r.body.guidelines).toContain("stable selectors");
  });

  it("every /api/config/schema example is a valid envelope for its adapter, safe for its own host", async () => {
    const r = await call(configSchema, "GET", "/api/config/schema");
    const examples = r.body.examples as Record<string, { adapter: AdapterType; config: unknown }>;
    expect(Object.keys(examples)).toEqual(expect.arrayContaining(["json", "html", "browser"]));
    for (const [name, ex] of Object.entries(examples)) {
      expect(ConfigEnvelope.safeParse(ex).success, name).toBe(true);
      const schema = ex.adapter === "browser" ? BrowserConfig : defaultRegistry[ex.adapter]!.configSchema;
      expect(schema.safeParse(ex.config).success, name).toBe(true);
      expect(checkConfigSafety(ex.adapter, ex.config, "https://acme.dev/careers"), name).toEqual([]);
    }
  });

  it("tasks: start dispatches the workflow; duplicates return the running task; a GitHub error fails it", async () => {
    vi.stubEnv("GITHUB_DISPATCH_TOKEN", "ghp_test");
    vi.stubEnv("GITHUB_REPO", "me/job-radar");
    github.status = 204;
    const first = await call(startTask, "POST", "/api/tasks", { body: { type: "scan" } });
    expect(first).toMatchObject({ status: 201, body: { created: true, task: { type: "scan", status: "queued" } } });
    expect(github.calls.at(-1)).toEqual({
      url: "https://api.github.com/repos/me/job-radar/actions/workflows/task.yml/dispatches",
      body: { ref: "main", inputs: { task_id: first.body.task.id } },
    });
    const dup = await call(startTask, "POST", "/api/tasks", { body: { type: "scan", payload: {} } });
    expect(dup).toMatchObject({ status: 200, body: { created: false, task: { id: first.body.task.id } } });
    expect((await call(listTasks, "GET", "/api/tasks?type=scan")).body.items).toHaveLength(1);
    expect((await call(getTask, "GET", "/x", { params: { id: first.body.task.id } })).body).toMatchObject({ status: "queued" });

    github.status = 401;
    const failed = await call(startTask, "POST", "/api/tasks", { body: { type: "detect", payload: { sourceId: "railway" } } });
    expect(failed.body.task).toMatchObject({ status: "failed", error: "GitHub dispatch failed: 401 Bad credentials" });
    expect((await call(startTask, "POST", "/api/tasks", { body: { type: "ai_setup", payload: {} } })).status).toBe(400);
  });
});
