import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { applications, jobs, sources, workerTasks } from "../schema/index";
import { createTestDb, testDatabaseUrl, type TestDb } from "../testing";
import { createApplication, createApplicationFromJob, getApplication, undoApplicationFromJob, updateApplication } from "./applications";
import { createCompany, updateCompany } from "./companies";
import { ConflictError } from "./errors";
import { insertNewJobs, setTriage, updateJob } from "./jobs";
import { getJob, listApplications, listJobs } from "./queries";
import { saveSourceConfig, updateSource } from "./sources";
import {
  appendTaskLog,
  createTask,
  failStaleTasks,
  finishTask,
  getTask,
  listActiveTasks,
  markTaskRunning,
  STALE_QUEUED_MS,
} from "./tasks";

const NOW = new Date("2026-11-28T09:00:00Z");

describe.skipIf(!testDatabaseUrl())("write repositories (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  let companyId: string;
  let sourceId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestDb();
    ({ id: companyId, sourceId } = await createCompany(t.db, { name: "Globex", careerUrl: "https://jobs.lever.co/globex", interest: "Interst" }));
    await saveSourceConfig(t.db, sourceId, "lever", { site: "globex", region: "global" }, "detect");
    const row = (key: string, title: string, workplace: "remote" | "hybrid") => ({
      job: { key, sourceId, title, url: `https://jobs.lever.co/globex/${key}`, companyName: "Globex", workplace, location: "Remote" },
      companyId,
      filter: "pass" as const,
      filterReason: "remote",
    });
    await insertNewJobs(t.db, [row("a", "Backend Engineer", "remote"), row("b", "Frontend Engineer", "hybrid"), row("c", "Platform Engineer", "remote")], NOW);
    for (const j of await t.db.select({ id: jobs.id, key: jobs.key }).from(jobs)) ids[j.key] = j.id;
  }, 60_000);
  afterAll(async () => {
    await t?.cleanup();
  });

  it("createCompany makes the main source; duplicates conflict; LinkedIn → manual", async () => {
    expect(sourceId).toBe("globex");
    await expect(createCompany(t.db, { name: "globex" })).rejects.toBeInstanceOf(ConflictError);
    const li = await createCompany(t.db, { name: "Initech", careerUrl: "https://www.linkedin.com/company/initech/jobs" });
    const [src] = await t.db.select().from(sources).where(eq(sources.id, li.sourceId));
    expect(src?.status).toBe("manual");
  });

  it("updateCompany edits fields and resets the source when the career URL changes", async () => {
    expect(await updateCompany(t.db, companyId, { size: "Medium (40-100)" })).toBe(true);
    let [src] = await t.db.select().from(sources).where(eq(sources.id, sourceId));
    expect(src).toMatchObject({ adapter: "lever", status: "ok" });
    expect(await updateCompany(t.db, companyId, { careerUrl: "https://jobs.ashbyhq.com/globex" })).toBe(true);
    [src] = await t.db.select().from(sources).where(eq(sources.id, sourceId));
    expect(src).toMatchObject({ url: "https://jobs.ashbyhq.com/globex", adapter: null, status: "unconfigured" });
    await expect(updateCompany(t.db, companyId, { name: "Initech" })).rejects.toBeInstanceOf(ConflictError);
    expect(await updateCompany(t.db, "00000000-0000-4000-8000-000000000000", { size: "x" })).toBe(false);
  });

  it("updateSource marks manual with a reason and toggles enabled", async () => {
    expect(await updateSource(t.db, sourceId, { status: "manual", notes: "needs login", enabled: false })).toBe(true);
    const [src] = await t.db.select().from(sources).where(eq(sources.id, sourceId));
    expect(src).toMatchObject({ status: "manual", notes: "needs login", enabled: false });
    expect(await updateSource(t.db, "nope", { enabled: true })).toBe(false);
    expect(await updateSource(t.db, sourceId, {})).toBe(true);
  });

  it("triage: single, bulk, back to new clears triaged_at; notes", async () => {
    expect(await updateJob(t.db, ids.b!, { triage: "later", notes: "ask about visa" }, NOW)).toBe(true);
    let [b] = await t.db.select().from(jobs).where(eq(jobs.id, ids.b!));
    expect(b).toMatchObject({ triage: "later", notes: "ask about visa" });
    expect(b?.triagedAt?.toISOString()).toBe(NOW.toISOString());
    expect(await setTriage(t.db, [ids.b!, ids.c!], "skip", NOW)).toBe(2);
    expect(await updateJob(t.db, ids.b!, { triage: "new" }, NOW)).toBe(true);
    [b] = await t.db.select().from(jobs).where(eq(jobs.id, ids.b!));
    expect(b).toMatchObject({ triage: "new", triagedAt: null });
    expect(await updateJob(t.db, "00000000-0000-4000-8000-000000000000", { triage: "skip" }, NOW)).toBe(false);
  });

  it("listJobs filters by workplace, interest and company search", async () => {
    expect((await listJobs(t.db, { workplace: ["hybrid"] })).items.map((j) => j.title)).toEqual(["Frontend Engineer"]);
    expect((await listJobs(t.db, { interest: ["Interst"] })).total).toBe(3);
    expect((await listJobs(t.db, { interest: ["Can be"] })).total).toBe(0);
    expect((await listJobs(t.db, { companyQ: "glob" })).total).toBe(3);
  });

  it("Apply creates a draft application; undo puts the job back", async () => {
    const app = await createApplicationFromJob(t.db, ids.a!, "2026-11-28", NOW);
    expect(app).not.toBeNull();
    const [row] = await t.db.select().from(applications).where(eq(applications.id, app!.id));
    expect(row).toMatchObject({ status: "draft", jobId: ids.a, position: "Backend Engineer", companyId, appliedOn: "2026-11-28" });
    const [a] = await t.db.select().from(jobs).where(eq(jobs.id, ids.a!));
    expect(a).toMatchObject({ triage: "apply", applied: true });
    await expect(createApplicationFromJob(t.db, ids.a!, "2026-11-28", NOW)).rejects.toBeInstanceOf(ConflictError);
    expect(await createApplicationFromJob(t.db, "00000000-0000-4000-8000-000000000000", "2026-11-28", NOW)).toBeNull();

    expect(await undoApplicationFromJob(t.db, app!.id, NOW)).toEqual({ jobId: ids.a });
    const [back] = await t.db.select().from(jobs).where(eq(jobs.id, ids.a!));
    expect(back).toMatchObject({ triage: "new", applied: false });
    expect(await t.db.select().from(applications)).toHaveLength(0);

    const again = await createApplicationFromJob(t.db, ids.a!, "2026-11-28", NOW);
    await t.db.update(applications).set({ status: "applied" }).where(eq(applications.id, again!.id));
    await expect(undoApplicationFromJob(t.db, again!.id, NOW)).rejects.toBeInstanceOf(ConflictError);
  });

  it("manual applications link the company by name; edits normalize the link; filters", async () => {
    const { id } = await createApplication(t.db, {
      appliedOn: "2026-11-20",
      companyName: " globex ",
      position: "Staff Engineer",
      jobLink: "https://Boards.example.com/jobs/1/?utm_source=x",
      status: "applied",
    });
    expect(await getApplication(t.db, id)).toMatchObject({ companyId, companyName: "globex", jobLink: "https://boards.example.com/jobs/1" });
    const other = await createApplication(t.db, { appliedOn: "2026-10-01", companyName: "Nowhere Ltd", position: "Dev", status: "applied" });
    expect((await getApplication(t.db, other.id))?.companyId).toBeNull();

    expect(await updateApplication(t.db, id, { status: "screening", needFollowUp: true, hrCallDate: "2026-11-25", jobLink: "https://x.io/a/" })).toBe(true);
    expect(await getApplication(t.db, id)).toMatchObject({ status: "screening", needFollowUp: true, hrCallDate: "2026-11-25", jobLink: "https://x.io/a" });
    expect(await updateApplication(t.db, other.id, { companyName: "Globex" })).toBe(true);
    expect((await getApplication(t.db, other.id))?.companyId).toBe(companyId);
    expect(await updateApplication(t.db, "00000000-0000-4000-8000-000000000000", { notes: "x" })).toBe(false);

    expect((await listApplications(t.db, { needFollowUp: true })).map((a) => a.id)).toEqual([id]);
    expect((await listApplications(t.db, { appliedFrom: "2026-11-01", appliedTo: "2026-11-21" })).map((a) => a.id)).toEqual([id]);
    expect((await listApplications(t.db, { q: "staff" })).map((a) => a.id)).toEqual([id]);
    expect(await getJob(t.db, ids.a!)).toMatchObject({ id: ids.a, applicationId: expect.any(String) });
    expect((await getJob(t.db, ids.b!))?.applicationId).toBeNull();
  });

  it("tasks: dedupe, run, log, finish, stale guard", async () => {
    const first = await createTask(t.db, "scan", {}, NOW);
    expect(first.created).toBe(true);
    const dup = await createTask(t.db, "scan", {}, NOW);
    expect(dup).toMatchObject({ created: false, task: { id: first.task.id } });
    expect((await createTask(t.db, "detect", { sourceId: "x" }, NOW)).created).toBe(true);
    expect((await listActiveTasks(t.db, "scan")).map((x) => x.id)).toEqual([first.task.id]);

    expect(await markTaskRunning(t.db, first.task.id, "https://github.com/o/r/actions/runs/1", NOW)).toBe(true);
    expect(await markTaskRunning(t.db, first.task.id, null, NOW)).toBe(false);
    await appendTaskLog(t.db, first.task.id, ["[09:00:01] fetching", "[09:00:02] done"]);
    await appendTaskLog(t.db, first.task.id, ["[09:00:03] more"]);
    await finishTask(t.db, first.task.id, { status: "succeeded", result: { runId: "r1" }, now: NOW });
    expect(await getTask(t.db, first.task.id)).toMatchObject({
      status: "succeeded",
      log: "[09:00:01] fetching\n[09:00:02] done\n[09:00:03] more\n",
      result: { runId: "r1" },
      ghRunUrl: "https://github.com/o/r/actions/runs/1",
    });

    // After finishing, the same request creates a new task.
    expect((await createTask(t.db, "scan", {}, NOW)).created).toBe(true);
    const later = new Date(NOW.getTime() + STALE_QUEUED_MS + 1000);
    expect(await failStaleTasks(t.db, later)).toBe(2);
    expect(await t.db.select().from(workerTasks).where(eq(workerTasks.status, "queued"))).toHaveLength(0);
  });
});
