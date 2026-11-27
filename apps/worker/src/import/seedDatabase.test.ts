import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSourceRef, schema } from "@job-radar/db";
import { createTestDb, testDatabaseUrl, type TestDb } from "@job-radar/db/testing";
import { seedDatabase } from "./seedDatabase";
import { readWorkbook, type SheetTab } from "./readXlsx";

const NAMES = { companies: "Companies", resources: "Resources", applications: "Applications" };

/** A small workbook shaped like the real sheet: hyperlinks, a date cell, a checkbox, typos in headers. */
async function writeFixtureWorkbook(path: string): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const companies = wb.addWorksheet("Companies");
  companies.addRow(["Name", "Career Page", "Size", "Interest Level", "Linkedin", "Count of Applications"]);
  companies.addRow(["ElevenLabs", { text: "jobs", hyperlink: "https://jobs.ashbyhq.com/elevenlabs" }, "X-Large", "Interst", "", 2]);
  companies.addRow(["Railway", "https://railway.com/careers", "Medium (40-100)", "Can be", "", 0]);
  companies.addRow(["LinkedOnly", "https://www.linkedin.com/company/linkedonly/jobs", "", "", "", 0]);
  companies.addRow([]);
  companies.addRow(["", "https://orphan.example", "", "", "", 0]);

  const resources = wb.addWorksheet("Resources");
  resources.addRow(["Name", "Link"]);
  resources.addRow(["Jobgether", { text: "site", hyperlink: "https://jobgether.com" }]);

  const apps = wb.addWorksheet("Applications");
  apps.addRow(["Date", "Compnay name", "Position", "Job link", "Staus", "Need folow up", "Mood"]);
  apps.addRow([new Date(Date.UTC(2026, 9, 1)), "ElevenLabs", "Full-Stack Engineer", { text: "link", hyperlink: "https://jobs.ashbyhq.com/elevenlabs/abc?utm_source=li" }, "", true, "ok"]);
  apps.addRow(["15.10.2026", "Unknown Co", "Backend Engineer", "", "skiped", false, ""]);
  apps.addRow(["not a date", "Broken", "Row", "", "", false, ""]);
  await wb.xlsx.writeFile(path);
}

let dir: string;
let tabs: SheetTab[];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "jr-xlsx-"));
  const file = join(dir, "sheet.xlsx");
  await writeFixtureWorkbook(file);
  tabs = await readWorkbook(file);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("readWorkbook", () => {
  it("reads tabs, headers, hyperlinks, dates and booleans; skips empty rows", () => {
    expect(tabs.map((t) => [t.name, t.rows.length])).toEqual([
      ["Companies", 4],
      ["Resources", 1],
      ["Applications", 3],
    ]);
    const [, , apps] = tabs;
    const first = apps!.rows[0]!.cells;
    expect(first["Job link"]).toMatchObject({ text: "link", hyperlink: "https://jobs.ashbyhq.com/elevenlabs/abc?utm_source=li" });
    expect(first["Date"]?.date?.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(first["Need folow up"]?.bool).toBe(true);
    expect(apps!.rows[0]!.rowNumber).toBe(2);
  });
});

describe.skipIf(!testDatabaseUrl())("seedDatabase (TEST_DATABASE_URL)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => {
    await t?.cleanup();
  });

  it("without a file seeds settings only (once)", async () => {
    const dry = await seedDatabase(t.db, { names: NAMES, dryRun: true });
    expect(dry).toEqual({ dryRun: true, settings: ["profile", "candidate"], sheet: null });
    expect(await t.db.select().from(schema.settings)).toHaveLength(0);

    expect((await seedDatabase(t.db, { names: NAMES, dryRun: false })).settings).toEqual(["profile", "candidate"]);
    expect((await seedDatabase(t.db, { names: NAMES, dryRun: false })).settings).toEqual([]);
  });

  it("dry run reports changes but writes nothing", async () => {
    const r = (await seedDatabase(t.db, { tabs, names: NAMES, dryRun: true })).sheet!;
    expect(r.companies).toMatchObject({ inserted: 3, skipped: 1 });
    expect(await t.db.select().from(schema.companies)).toHaveLength(0);
  });

  it("imports companies, sources, resources and applications", async () => {
    const r = (await seedDatabase(t.db, { tabs, names: NAMES, dryRun: false })).sheet!;
    expect(r.missingTabs).toEqual([]);
    expect(r.companies).toEqual({ inserted: 3, updated: 0, unchanged: 0, skipped: 1 });
    expect(r.resources).toEqual({ inserted: 1, updated: 0, unchanged: 0, skipped: 0 });
    expect(r.sources).toMatchObject({ inserted: 4, manual: 1 });
    expect(r.applications).toMatchObject({ inserted: 2, skipped: 1, linkedToCompany: 1 });
    expect(r.problems.map((p) => [p.tab, p.row])).toEqual(
      expect.arrayContaining([
        ["Companies", 6],
        ["Applications", 4],
      ]),
    );

    expect(await getSourceRef(t.db, "elevenlabs")).toMatchObject({ url: "https://jobs.ashbyhq.com/elevenlabs", status: "unconfigured", interest: "Interst" });
    expect(await getSourceRef(t.db, "linkedonly")).toMatchObject({ status: "manual" });
    expect(await getSourceRef(t.db, "jobgether")).toMatchObject({ ownerType: "resource", url: "https://jobgether.com" });

    const apps = await t.db.select().from(schema.applications);
    const eleven = apps.find((a) => a.companyName === "ElevenLabs");
    expect(eleven).toMatchObject({
      appliedOn: "2026-10-01",
      jobLink: "https://jobs.ashbyhq.com/elevenlabs/abc",
      status: "applied",
      needFollowUp: true,
      extra: { Mood: "ok" },
    });
    expect(eleven?.companyId).not.toBeNull();
    expect(apps.find((a) => a.companyName === "Unknown Co")).toMatchObject({ status: "skipped", appliedOn: "2026-10-15", companyId: null });
  });

  it("is idempotent: a second run inserts nothing", async () => {
    const r = (await seedDatabase(t.db, { tabs, names: NAMES, dryRun: false })).sheet!;
    expect([r.companies.inserted, r.resources.inserted, r.sources.inserted, r.applications.inserted]).toEqual([0, 0, 0, 0]);
    expect([r.companies.updated, r.sources.updated, r.applications.updated]).toEqual([0, 0, 0]);
  });

  it("reports missing tabs", async () => {
    const r = (await seedDatabase(t.db, { tabs, names: { ...NAMES, resources: "Agencies" }, dryRun: true })).sheet!;
    expect(r.missingTabs).toEqual(["Agencies"]);
  });
});
