import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { RawJob } from "@job-radar/core";
import { createHttpClient, silentLogger, type AdapterRegistry } from "@job-radar/adapters";
import { createTask, ensureOwnerSource, getSourceRef, getTask, schema, upsertCompanyByName } from "@job-radar/db";
import { seedSettings } from "@job-radar/db/seed-settings";
import { createTestDb, testDatabaseUrl, type TestDb } from "@job-radar/db/testing";
import { runTask } from "./runTask";
import { createTaskLogger, formatTaskLine } from "./taskLog";

const NOW = new Date("2026-11-28T10:00:00Z");
const board: RawJob[] = [
  { externalId: "1", title: "Senior Backend Engineer", url: "https://jobs.lever.co/acme/1", location: "Remote" },
  { externalId: "2", title: "Account Executive", url: "https://jobs.lever.co/acme/2", location: "Remote" },
];
const registry: AdapterRegistry = {
  lever: {
    type: "lever",
    configSchema: z.object({ site: z.string(), region: z.enum(["global", "eu"]).default("global") }) as never,
    async fetchJobs() {
      return board;
    },
  },
};

describe("formatTaskLine", () => {
  it("short forms for scan lines, generic key=value otherwise, Kyiv time", () => {
    expect(formatTaskLine({ source: "acme", ok: true, count: 3, new: 1, ms: 120 }, "source", NOW)).toBe("[12:00:00] source acme ok · 3 jobs · 1 new · 120 ms");
    expect(formatTaskLine({ source: "x", ok: false, count: 0, new: 0, ms: 5, error: "http: 403" }, "source", NOW)).toContain("FAILED · 0 jobs · 0 new · 5 ms · http: 403");
    expect(formatTaskLine({ messages: 2, jobs: 9, nested: { a: 1 } }, "digest sent", NOW)).toBe("[12:00:00] digest sent messages=2 jobs=9");
    expect(formatTaskLine("plain text", undefined, NOW)).toBe("[12:00:00] plain text");
  });
});

describe.skipIf(!testDatabaseUrl())("runTask (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  const deps = () => ({ db: t.db, log: silentLogger, http: createHttpClient(), registry, now: () => NOW });

  beforeAll(async () => {
    t = await createTestDb();
    await seedSettings(t.db);
    const acme = await upsertCompanyByName(t.db, { name: "Acme", careerUrl: "https://jobs.lever.co/acme" });
    await ensureOwnerSource(t.db, { ownerType: "company", ownerId: acme.id, ownerName: "Acme", url: "https://jobs.lever.co/acme", status: "unconfigured" });
  }, 60_000);
  afterAll(async () => {
    await t?.cleanup();
  });

  it("detect: finds and saves the board", async () => {
    const out = await runTask({ id: "x", type: "detect", payload: { sourceId: "acme" } }, deps());
    expect(out).toMatchObject({ status: "succeeded", result: { detection: { adapter: "lever" }, verified: true, saved: true } });
    expect(await getSourceRef(t.db, "acme")).toMatchObject({ adapter: "lever", status: "ok" });
  });

  it("test_source: previews a config; saveOnPass saves it as external with notes", async () => {
    const preview = await runTask({ id: "x", type: "test_source", payload: { sourceId: "acme" } }, deps());
    expect(preview).toMatchObject({ status: "succeeded", result: { ok: true, count: 2, saved: false, matching: { pass: 1, reject: 1 } } });
    const save = await runTask(
      { id: "x", type: "test_source", payload: { sourceId: "acme", adapter: "lever", config: { site: "acme", region: "eu" }, notes: "via tool", saveOnPass: true } },
      deps(),
    );
    expect(save).toMatchObject({ status: "succeeded", result: { ok: true, saved: true } });
    const [src] = await t.db.select().from(schema.sources);
    expect(src).toMatchObject({ configOrigin: "external", adapterConfig: { site: "acme", region: "eu" }, notes: "via tool" });
    expect(await runTask({ id: "x", type: "test_source", payload: { sourceId: "nope" } }, deps())).toMatchObject({ status: "failed" });
  });

  it("scan: runs with the task id and returns the run; its log reaches worker_tasks.log", async () => {
    const { task } = await createTask(t.db, "scan", {}, NOW);
    const tlog = createTaskLogger(t.db, task.id, silentLogger, { intervalMs: 50, now: () => NOW });
    const out = await runTask(task, { ...deps(), log: tlog });
    await tlog.close();
    expect(out).toMatchObject({ status: "succeeded", result: { status: "ok" } });
    const runId = (out.result as { runId: string }).runId;
    const run = (await t.db.select().from(schema.runs)).find((r) => r.id === runId);
    expect(run).toMatchObject({ taskId: task.id, trigger: "ui" });
    const log = (await getTask(t.db, task.id))!.log;
    expect(log).toContain("source acme ok · 2 jobs · 1 new");
    expect(log).toContain("scan ok: 1/1 sources ok");
  });

  it("unsupported types fail cleanly", async () => {
    expect(await runTask({ id: "x", type: "ai_setup", payload: {} }, deps())).toMatchObject({ status: "failed", error: expect.stringMatching(/isn't supported/) });
  });
});
