import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { matchApplied, type NormalizedJob } from "@job-radar/core";
import { applications, companies, jobs, sources } from "../schema/index";
import { seedSettings } from "../seedSettings";
import { createTestDb, testDatabaseUrl, type TestDb } from "../testing";
import { upsertCompanyByName, upsertResourceByName } from "./companies";
import { listApplicationsForMatching, markJobsApplied, upsertApplication } from "./applications";
import {
  insertNewJobs,
  listDigestCandidates,
  listStoredJobsLite,
  listUnappliedOpenJobs,
  markJobsMissing,
  markJobsNotified,
  markJobsSeen,
  reopenJobs,
} from "./jobs";
import { withScanLock } from "./locks";
import { deleteRunSourceResultsBefore, finishRun, insertRunSourceResults, startRun } from "./runs";
import { getProfile, upsertSetting } from "./settings";
import {
  ensureOwnerSource,
  getSourceRef,
  listRunnableSources,
  countSourcesByStatus,
  listAllSourceRefs,
  listUnconfiguredSources,
  updateSource,
  saveSourceConfig,
  updateSourceHealth,
} from "./sources";

const NOW = new Date("2026-11-27T05:23:00Z");

const job = (key: string, sourceId: string, over: Partial<NormalizedJob> = {}): NormalizedJob => ({
  key,
  sourceId,
  title: `Engineer ${key}`,
  url: `https://jobs.example.com/${key}`,
  companyName: "Acme",
  workplace: "remote",
  location: "Remote",
  ...over,
});

describe.skipIf(!testDatabaseUrl())("repositories (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => {
    await t?.cleanup();
  });

  it("seeds settings once and parses the profile", async () => {
    expect(await seedSettings(t.db)).toEqual(["profile", "candidate"]);
    expect(await seedSettings(t.db)).toEqual([]);
    const profile = await getProfile(t.db);
    expect(profile.fetch.concurrency).toBe(4);
  });

  it("upserts companies case-insensitively and reports outcomes", async () => {
    const a = await upsertCompanyByName(t.db, { name: "ElevenLabs", careerUrl: "https://jobs.ashbyhq.com/elevenlabs", interest: "Interst" });
    expect(a.outcome).toBe("inserted");
    expect((await upsertCompanyByName(t.db, { name: "elevenlabs", careerUrl: "https://jobs.ashbyhq.com/elevenlabs", interest: "Interst" })).outcome).toBe("unchanged");
    expect((await upsertCompanyByName(t.db, { name: "ELEVENLABS", interest: "Can be" })).outcome).toBe("updated");
    const [row] = await t.db.select().from(companies).where(eq(companies.id, a.id));
    expect(row).toMatchObject({ name: "ElevenLabs", interest: "Can be", careerUrl: "https://jobs.ashbyhq.com/elevenlabs" });
  });

  it("creates owner sources with unique slugs and resets config when the URL changes", async () => {
    const c1 = await upsertCompanyByName(t.db, { name: "Acme" });
    const r1 = await upsertResourceByName(t.db, { name: "Acme", url: "https://acme-agency.example" });
    const s1 = await ensureOwnerSource(t.db, { ownerType: "company", ownerId: c1.id, ownerName: "Acme", url: "https://jobs.lever.co/acme", status: "unconfigured" });
    const s2 = await ensureOwnerSource(t.db, { ownerType: "resource", ownerId: r1.id, ownerName: "Acme", url: "https://acme-agency.example", status: "unconfigured" });
    expect([s1, s2]).toEqual([
      { id: "acme", outcome: "inserted" },
      { id: "acme-2", outcome: "inserted" },
    ]);
    expect((await ensureOwnerSource(t.db, { ownerType: "company", ownerId: c1.id, ownerName: "Acme", url: "https://jobs.lever.co/acme", status: "unconfigured" })).outcome).toBe("unchanged");

    await saveSourceConfig(t.db, "acme", "lever", { site: "acme", region: "global" }, "detect");
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ status: "ok", adapter: "lever", ownerName: "Acme" });

    expect((await ensureOwnerSource(t.db, { ownerType: "company", ownerId: c1.id, ownerName: "Acme", url: "https://acme.com/careers", status: "unconfigured" })).outcome).toBe("updated");
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ status: "unconfigured", adapter: null, adapterConfig: null });
  });

  it("selects runnable sources (status, interest, archived, ids)", async () => {
    const skip = await upsertCompanyByName(t.db, { name: "Skipped Co", interest: "Need replase" });
    const arch = await upsertCompanyByName(t.db, { name: "Archived Co" });
    const live = await upsertCompanyByName(t.db, { name: "Live Co", interest: "Interst" });
    const broken = await upsertCompanyByName(t.db, { name: "Broken Co" });
    for (const [c, name] of [[skip, "Skipped Co"], [arch, "Archived Co"], [live, "Live Co"], [broken, "Broken Co"]] as const) {
      const s = await ensureOwnerSource(t.db, { ownerType: "company", ownerId: c.id, ownerName: name, url: `https://jobs.ashbyhq.com/${name}`, status: "unconfigured" });
      await saveSourceConfig(t.db, s.id, "ashby", { board: name }, "detect");
    }
    await t.db.update(companies).set({ archived: true }).where(eq(companies.id, arch.id));
    await updateSourceHealth(t.db, { id: "broken-co", status: "broken", consecutiveFailures: 2, lastError: "http 500", ok: false, jobCount: 0 }, NOW);

    const ids = async (f: Parameters<typeof listRunnableSources>[1]) => (await listRunnableSources(t.db, f)).map((s) => s.id);
    const base = await ids({ skipInterestLevels: ["Need replase"] });
    expect(base).toContain("live-co");
    expect(base).not.toContain("skipped-co");
    expect(base).not.toContain("archived-co");
    expect(base).not.toContain("broken-co");
    expect(await ids({ includeBroken: true, sourceIds: ["broken-co", "live-co"] })).toEqual(["broken-co", "live-co"]);
    expect((await listRunnableSources(t.db, { sourceIds: ["live-co"] }))[0]).toMatchObject({ interest: "Interst", ownerName: "Live Co" });
  });

  it("lists unconfigured sources with a URL", async () => {
    const c = await upsertCompanyByName(t.db, { name: "Fresh Co" });
    await ensureOwnerSource(t.db, { ownerType: "company", ownerId: c.id, ownerName: "Fresh Co", url: "https://fresh.example/careers", status: "unconfigured" });
    const m = await upsertCompanyByName(t.db, { name: "Manual Co" });
    await ensureOwnerSource(t.db, { ownerType: "company", ownerId: m.id, ownerName: "Manual Co", url: null, status: "manual" });
    const ids = (await listUnconfiguredSources(t.db)).map((s) => s.id);
    expect(ids).toContain("fresh-co");
    expect(ids).not.toContain("manual-co");

    // The digest's Monday counts: enabled sources only.
    const all = await listAllSourceRefs(t.db);
    const expected = (st: string) => all.filter((s) => s.enabled && s.status === st).length;
    const counts = await countSourcesByStatus(t.db, ["manual", "unconfigured"]);
    expect(counts).toEqual({ manual: expected("manual"), unconfigured: expected("unconfigured") });
    expect(counts.manual).toBeGreaterThan(0);
    await updateSource(t.db, "manual-co", { enabled: false });
    expect((await countSourcesByStatus(t.db, ["manual"])).manual).toBe(counts.manual - 1);
    expect(await countSourcesByStatus(t.db, [])).toEqual({});
  });

  it("round-trips jobs: insert (idempotent), seen, missing, close, reopen", async () => {
    const live = await getSourceRef(t.db, "live-co");
    expect(live).not.toBeNull();
    const rows = ["a", "b"].map((k) => ({ job: job(k, "live-co"), companyId: null, filter: "pass" as const, filterReason: "remote" }));
    expect(await insertNewJobs(t.db, rows, NOW)).toEqual(["a", "b"]);
    expect(await insertNewJobs(t.db, rows, NOW)).toEqual([]);

    const later = new Date(NOW.getTime() + 86_400_000);
    await markJobsSeen(t.db, [{ key: "a", title: "Engineer A (renamed)", location: "Remote, EU" }], later);
    await markJobsMissing(t.db, [{ key: "b", missedRuns: 1 }], later, false);
    let stored = await listStoredJobsLite(t.db, ["live-co"]);
    expect(stored.find((s) => s.key === "a")).toMatchObject({ title: "Engineer A (renamed)", location: "Remote, EU", missedRuns: 0, state: "open" });
    expect(stored.find((s) => s.key === "b")).toMatchObject({ missedRuns: 1, state: "open" });

    await markJobsMissing(t.db, [{ key: "b", missedRuns: 2 }], later, true);
    const [closed] = await t.db.select().from(jobs).where(eq(jobs.key, "b"));
    expect(closed).toMatchObject({ state: "closed", missedRuns: 2 });
    expect(closed?.closedAt?.toISOString()).toBe(later.toISOString());

    await reopenJobs(t.db, [{ key: "b", title: "Engineer b", location: "Remote" }], later);
    stored = await listStoredJobsLite(t.db, ["live-co"]);
    expect(stored.find((s) => s.key === "b")).toMatchObject({ state: "open", missedRuns: 0 });
  });

  it("records runs and per-source results, with retention", async () => {
    const runId = await startRun(t.db, { trigger: "local", now: new Date("2026-01-01T00:00:00Z") });
    await insertRunSourceResults(t.db, runId, [{ sourceId: "live-co", ok: true, jobCount: 2, newCount: 2, durationMs: 120 }]);
    await finishRun(t.db, runId, {
      status: "ok",
      finishedAt: new Date("2026-01-01T00:01:00Z"),
      counters: { sourcesTotal: 1, sourcesOk: 1, sourcesFailed: 0, jobsFetched: 2, jobsNew: 2, jobsNewMatching: 2, jobsClosed: 0 },
    });
    expect(await deleteRunSourceResultsBefore(t.db, new Date("2026-08-29T00:00:00Z"))).toBe(1);
  });

  it("upserts applications by link, or by company + position + date", async () => {
    const base = { appliedOn: "2026-10-01", companyName: "Acme", position: "Backend Engineer", status: "applied" as const };
    expect((await upsertApplication(t.db, { ...base, jobLink: "https://jobs.lever.co/acme/1" })).outcome).toBe("inserted");
    expect((await upsertApplication(t.db, { ...base, jobLink: "https://jobs.lever.co/acme/1" })).outcome).toBe("unchanged");
    expect((await upsertApplication(t.db, { ...base, jobLink: "https://jobs.lever.co/acme/1", status: "screening" })).outcome).toBe("updated");
    // Same posting, another day: a separate entry.
    expect((await upsertApplication(t.db, { ...base, appliedOn: "2026-10-20", jobLink: "https://jobs.lever.co/acme/1" })).outcome).toBe("inserted");
    expect((await upsertApplication(t.db, { ...base, companyName: "Beta", extra: { Interview: "x" } })).outcome).toBe("inserted");
    expect((await upsertApplication(t.db, { ...base, companyName: "Beta", extra: { Interview: "x" } })).outcome).toBe("unchanged");
    // Matching is case-insensitive; a re-import with different casing updates the stored text.
    expect((await upsertApplication(t.db, { ...base, companyName: "beta", position: "backend engineer", extra: { Interview: "x" } })).outcome).toBe("updated");
  });

  it("marks applied jobs, links applications once, and tracks digest candidates", async () => {
    const rows = ["d1", "d2", "d3"].map((k) => ({ job: job(k, "live-co"), companyId: null, filter: "pass" as const, filterReason: "remote" }));
    await insertNewJobs(t.db, rows, NOW);
    const ids = Object.fromEntries((await t.db.select({ key: jobs.key, id: jobs.id }).from(jobs)).map((r) => [r.key, r.id]));
    const { id: appId } = await upsertApplication(t.db, { appliedOn: "2026-11-01", companyName: "Acme", position: "x", status: "applied", jobLink: rows[0]!.job.url });

    const unapplied = await listUnappliedOpenJobs(t.db);
    const matches = matchApplied(unapplied, await listApplicationsForMatching(t.db));
    expect(matches).toEqual([{ jobId: ids.d1, applicationId: appId }]);
    await markJobsApplied(t.db, matches, NOW);
    // A second link attempt for the same job by another application is ignored (unique job_id).
    await markJobsApplied(t.db, [{ jobId: ids.d1!, applicationId: appId }], NOW);
    const [app] = await t.db.select().from(applications).where(eq(applications.id, appId));
    expect(app?.jobId).toBe(ids.d1);

    let candidates = (await listDigestCandidates(t.db)).map((c) => c.id);
    expect(candidates).not.toContain(ids.d1);
    expect(candidates).toEqual(expect.arrayContaining([ids.d2, ids.d3]));

    await markJobsNotified(t.db, [ids.d2!], NOW);
    candidates = (await listDigestCandidates(t.db)).map((c) => c.id);
    expect(candidates).not.toContain(ids.d2);
    expect(candidates).toContain(ids.d3);
  });

  it("allows only one scan lock holder at a time", async () => {
    let inner: unknown;
    const outer = await withScanLock(t.db, async () => {
      inner = await withScanLock(t.db, async () => "should not run");
      return "outer";
    });
    expect(outer).toEqual({ acquired: true, value: "outer" });
    expect(inner).toEqual({ acquired: false });
    expect(await withScanLock(t.db, async () => 1)).toEqual({ acquired: true, value: 1 });
  });

  it("settings upsert overwrites", async () => {
    const profile = await getProfile(t.db);
    await upsertSetting(t.db, "profile", { ...profile, interestOrder: ["Can be"] });
    expect((await getProfile(t.db)).interestOrder).toEqual(["Can be"]);
    const [src] = await t.db.select().from(sources).where(eq(sources.id, "live-co"));
    expect(src?.lastRunAt).toBeNull();
  });
});
