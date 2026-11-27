import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { RawJob } from "@job-radar/core";
import { createHttpClient, silentLogger, SourceError, type AdapterRegistry } from "@job-radar/adapters";
import { ensureOwnerSource, getSourceRef, schema, upsertCompanyByName, withScanLock } from "@job-radar/db";
import { seedSettings } from "@job-radar/db/seed-settings";
import { createTestDb, testDatabaseUrl, type TestDb } from "@job-radar/db/testing";
import { runScan, type ScanOptions } from "./runScan";

const DAY = 86_400_000;
const T0 = new Date("2026-11-27T05:23:00Z").getTime();

/** The fake Lever board's current postings (mutable per test step). */
let board: RawJob[] = [];
let failNext = false;

const posting = (id: string, title: string, location: string): RawJob => ({
  externalId: id,
  title,
  url: `https://jobs.lever.co/acme/${id}`,
  location,
});

const registry: AdapterRegistry = {
  lever: {
    type: "lever",
    configSchema: { safeParse: (c: unknown) => ({ success: true, data: c }) } as never,
    async fetchJobs() {
      if (failNext) {
        failNext = false;
        throw new SourceError("http", "HTTP 503 from lever", { status: 503 });
      }
      return board;
    },
  },
};

describe.skipIf(!testDatabaseUrl())("runScan (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  let day = 0;
  const scan = (over: Partial<ScanOptions> = {}) =>
    runScan(
      { trigger: "local", dryRun: false, notify: false, includeBroken: false, ...over },
      { db: t.db, log: silentLogger, http: createHttpClient(), registry, now: () => new Date(T0 + day * DAY) },
    );
  const jobRow = async (key: string) => (await t.db.select().from(schema.jobs).where(eq(schema.jobs.key, key)))[0];

  beforeAll(async () => {
    t = await createTestDb();
    await seedSettings(t.db);
    const acme = await upsertCompanyByName(t.db, { name: "Acme", careerUrl: "https://jobs.lever.co/acme" });
    await ensureOwnerSource(t.db, { ownerType: "company", ownerId: acme.id, ownerName: "Acme", url: "https://jobs.lever.co/acme", status: "unconfigured" });
    board = [
      posting("1", "Senior Backend Engineer", "Remote"),
      posting("2", "Software Engineer", "Remote (US)"),
      posting("3", "Account Executive", "Remote"),
    ];
  }, 60_000);
  afterAll(async () => {
    await t?.cleanup();
  });

  it("dry run detects and filters but writes nothing", async () => {
    const s = await scan({ dryRun: true });
    expect(s).toMatchObject({ dryRun: true, runId: null });
    expect(s.detected).toEqual([expect.objectContaining({ source: "acme", saved: false })]);
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ status: "unconfigured", adapter: null });
    expect(await t.db.select().from(schema.runs)).toHaveLength(0);
  });

  it("run 1: detects the board, stores pass + review jobs, drops rejects", async () => {
    const s = await scan();
    expect(s.status).toBe("ok");
    expect(s.detected).toEqual([expect.objectContaining({ source: "acme", saved: true })]);
    expect(s.sources).toEqual([expect.objectContaining({ source: "acme", ok: true, fetched: 3, new: 2, review: 1, rejected: 1 })]);
    expect(s.counters).toMatchObject({ sourcesTotal: 1, sourcesOk: 1, jobsFetched: 3, jobsNew: 2, jobsNewMatching: 1 });

    expect(await getSourceRef(t.db, "acme")).toMatchObject({ adapter: "lever", status: "ok", lastJobCount: 3 });
    expect(await jobRow("lever:acme:1")).toMatchObject({ filter: "pass", state: "open", companyName: "Acme", workplace: "remote" });
    expect(await jobRow("lever:acme:2")).toMatchObject({ filter: "review" });
    expect((await jobRow("lever:acme:2"))?.filterReason).toContain("remote-restricted");
    expect(await jobRow("lever:acme:3")).toBeUndefined();

    const [run] = await t.db.select().from(schema.runs);
    expect(run).toMatchObject({ status: "ok", jobsNew: 2, trigger: "local" });
    expect(await t.db.select().from(schema.runSourceResults)).toEqual([expect.objectContaining({ sourceId: "acme", ok: true, jobCount: 3, newCount: 2 })]);
  });

  it("run 2: inserts nothing new and bumps last_seen_at", async () => {
    day = 1;
    const s = await scan();
    expect(s.counters.jobsNew).toBe(0);
    expect((await jobRow("lever:acme:1"))?.lastSeenAt.toISOString()).toBe(new Date(T0 + DAY).toISOString());
    expect((await jobRow("lever:acme:1"))?.firstSeenAt.toISOString()).toBe(new Date(T0).toISOString());
  });

  it("closes a removed job after 2 trusted runs", async () => {
    board = board.filter((j) => j.externalId !== "2");
    day = 2;
    await scan();
    expect(await jobRow("lever:acme:2")).toMatchObject({ state: "open", missedRuns: 1 });
    day = 3;
    const s = await scan();
    expect(s.counters.jobsClosed).toBe(1);
    expect(await jobRow("lever:acme:2")).toMatchObject({ state: "closed", missedRuns: 2 });
  });

  it("a failing source becomes suspect and closes nothing", async () => {
    board = [];
    failNext = true;
    day = 4;
    const s = await scan();
    expect(s.status).toBe("partial");
    expect(s.sources[0]).toMatchObject({ ok: false, status: "suspect" });
    expect(s.sources[0]?.error).toMatch(/^http: HTTP 503/);
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ status: "suspect", consecutiveFailures: 1 });
    expect(await jobRow("lever:acme:1")).toMatchObject({ state: "open", missedRuns: 0 });
  });

  it("a sudden 0 after ≥ 3 jobs is suspect and untrusted", async () => {
    board = [
      posting("1", "Senior Backend Engineer", "Remote"),
      posting("3", "Account Executive", "Remote"),
      posting("4", "Frontend Engineer", "Hybrid, Warsaw"),
    ];
    day = 5;
    expect((await scan()).sources[0]).toMatchObject({ ok: true, status: "ok", fetched: 3, new: 1 });
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ lastJobCount: 3 });

    board = [];
    day = 6;
    const s = await scan();
    expect(s.sources[0]).toMatchObject({ ok: true, status: "suspect" });
    expect(await jobRow("lever:acme:1")).toMatchObject({ state: "open", missedRuns: 0 });
  });

  it("reopens a closed job that comes back", async () => {
    board = [posting("1", "Senior Backend Engineer", "Remote"), posting("2", "Software Engineer", "Remote (US)")];
    day = 7;
    const s = await scan();
    expect(s.counters.jobsNew).toBe(0);
    expect(await jobRow("lever:acme:2")).toMatchObject({ state: "open", missedRuns: 0, closedAt: null });
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ status: "ok", consecutiveFailures: 0 });
  });

  it("retries failed detection only after 7 days (unless --source)", async () => {
    const nope = await upsertCompanyByName(t.db, { name: "Nope Co", careerUrl: "https://nope.invalid/careers" });
    await ensureOwnerSource(t.db, { ownerType: "company", ownerId: nope.id, ownerName: "Nope Co", url: "https://nope.invalid/careers", status: "unconfigured" });
    const offline = createHttpClient({ fetchImpl: (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch, retries: 0 });
    const scanWith = (over: Partial<ScanOptions> = {}) =>
      runScan(
        { trigger: "local", dryRun: false, notify: false, includeBroken: false, ...over },
        { db: t.db, log: silentLogger, http: offline, registry: {}, now: () => new Date(T0 + day * DAY) },
      );
    day = 10;
    expect((await scanWith()).detected.map((d) => d.source)).toEqual(["nope-co"]);
    day = 12;
    expect((await scanWith()).detected).toEqual([]);
    expect((await scanWith({ sourceIds: ["nope-co"] })).detected.map((d) => d.source)).toEqual(["nope-co"]);
    day = 20;
    expect((await scanWith()).detected.map((d) => d.source)).toEqual(["nope-co"]);
  });

  it("returns locked while another scan holds the lock", async () => {
    const outer = await withScanLock(t.db, () => scan());
    expect(outer).toEqual({ acquired: true, value: expect.objectContaining({ status: "locked" }) });
  });
});
