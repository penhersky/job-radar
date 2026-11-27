import {
  companyIdsByName,
  ensureOwnerSource,
  upsertApplication,
  upsertCompanyByName,
  upsertResourceByName,
  type Db,
  type DbOrTx,
  type UpsertOutcome,
} from "@job-radar/db";
import { seedSettings } from "@job-radar/db/seed-settings";
import { normalizeHeader } from "./fields";
import { applicationColumns, companyColumns, mapApplicationRow, mapCompanyRow, mapResourceRow, resourceColumns } from "./mapRows";
import type { SheetTab } from "./readXlsx";

export interface TabNames {
  companies: string;
  resources: string;
  applications: string;
}

export interface Counts {
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
}

export interface ImportReport {
  dryRun: boolean;
  companies: Counts;
  resources: Counts;
  sources: Counts & { manual: number };
  applications: Counts & { linkedToCompany: number };
  problems: { tab: string; row: number; message: string }[];
  missingTabs: string[];
}

const counts = (): Counts => ({ inserted: 0, updated: 0, unchanged: 0, skipped: 0 });
const bump = (c: Counts, o: UpsertOutcome) => c[o]++;

/** Find a tab by name, ignoring case and punctuation. */
export function findTab(tabs: readonly SheetTab[], name: string): SheetTab | undefined {
  const n = normalizeHeader(name);
  return tabs.find((t) => normalizeHeader(t.name) === n);
}

class DryRunRollback extends Error {}

export interface SeedReport {
  dryRun: boolean;
  /** Settings keys inserted (only missing ones are). */
  settings: string[];
  /** Sheet import report, or null when no file was given. */
  sheet: ImportReport | null;
}

const emptyReport = (dryRun: boolean): ImportReport => ({
  dryRun,
  companies: counts(),
  resources: counts(),
  sources: { ...counts(), manual: 0 },
  applications: { ...counts(), linkedToCompany: 0 },
  problems: [],
  missingTabs: [],
});

/**
 * `pnpm db:seed [--file sheet.xlsx]`: settings defaults (if missing), then — when a workbook is given —
 * Companies → Resources → sources → Applications. One transaction; idempotent (upserts).
 * `dryRun` runs everything and rolls back, so the report shows exactly what would change.
 */
export async function seedDatabase(
  db: Db,
  opts: { tabs?: readonly SheetTab[]; names: TabNames; dryRun: boolean },
): Promise<SeedReport> {
  const report: SeedReport = { dryRun: opts.dryRun, settings: [], sheet: opts.tabs ? emptyReport(opts.dryRun) : null };
  try {
    await db.transaction(async (tx) => {
      report.settings = await seedSettings(tx);
      if (opts.tabs && report.sheet) await importInto(tx, opts.tabs, opts.names, report.sheet);
      if (opts.dryRun) throw new DryRunRollback();
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  return report;
}

async function importInto(db: DbOrTx, tabs: readonly SheetTab[], names: TabNames, report: ImportReport): Promise<void> {
  const problem = (tab: string, row: number, message: string) => report.problems.push({ tab, row, message });

  // Companies (+ their main source)
  const companiesTab = findTab(tabs, names.companies);
  if (!companiesTab) report.missingTabs.push(names.companies);
  else {
    const cols = companyColumns(companiesTab.headers);
    if (!cols.fields.name) problem(companiesTab.name, 1, "no Name column found");
    for (const row of companiesTab.rows) {
      const { record, problems } = mapCompanyRow(row, cols);
      problems.forEach((p) => problem(companiesTab.name, row.rowNumber, p));
      if (!record) {
        report.companies.skipped++;
        continue;
      }
      const c = await upsertCompanyByName(db, record.company);
      bump(report.companies, c.outcome);
      const s = await ensureOwnerSource(db, {
        ownerType: "company",
        ownerId: c.id,
        ownerName: record.company.name,
        url: record.sourceUrl,
        status: record.sourceStatus,
      });
      bump(report.sources, s.outcome);
      if (record.sourceStatus === "manual" && s.outcome !== "unchanged") report.sources.manual++;
    }
  }

  // Resources (+ their source)
  const resourcesTab = findTab(tabs, names.resources);
  if (!resourcesTab) report.missingTabs.push(names.resources);
  else {
    const cols = resourceColumns(resourcesTab.headers);
    if (!cols.fields.name) problem(resourcesTab.name, 1, "no Name column found");
    for (const row of resourcesTab.rows) {
      const { record, problems } = mapResourceRow(row, cols, resourcesTab.headers);
      problems.forEach((p) => problem(resourcesTab.name, row.rowNumber, p));
      if (!record) {
        report.resources.skipped++;
        continue;
      }
      const r = await upsertResourceByName(db, record.resource);
      bump(report.resources, r.outcome);
      const s = await ensureOwnerSource(db, {
        ownerType: "resource",
        ownerId: r.id,
        ownerName: record.resource.name,
        url: record.sourceUrl,
        status: record.sourceStatus,
      });
      bump(report.sources, s.outcome);
      if (record.sourceStatus === "manual" && s.outcome !== "unchanged") report.sources.manual++;
    }
  }

  // Applications (linked to companies by name)
  const appsTab = findTab(tabs, names.applications);
  if (!appsTab) report.missingTabs.push(names.applications);
  else {
    const cols = applicationColumns(appsTab.headers);
    for (const required of ["companyName", "appliedOn"] as const) {
      if (!cols.fields[required]) problem(appsTab.name, 1, `no column for ${required}`);
    }
    const companyIds = await companyIdsByName(db);
    for (const row of appsTab.rows) {
      const { record, problems } = mapApplicationRow(row, cols);
      problems.forEach((p) => problem(appsTab.name, row.rowNumber, p));
      if (!record) {
        report.applications.skipped++;
        continue;
      }
      const companyId = companyIds.get(record.companyName.toLowerCase()) ?? null;
      if (companyId) report.applications.linkedToCompany++;
      const a = await upsertApplication(db, { ...record, companyId });
      bump(report.applications, a.outcome);
    }
  }
}
