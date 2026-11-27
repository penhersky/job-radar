import { existsSync } from "node:fs";
import { withWorker } from "../context";
import { APPLICATION_FIELDS, COMPANY_FIELDS, COMPANY_IGNORED, RESOURCE_FIELDS, resolveColumns } from "../import/fields";
import { findTab, seedDatabase, type ImportReport, type TabNames } from "../import/seedDatabase";
import { readWorkbook, type SheetTab } from "../import/readXlsx";
import { userPath } from "../paths";
import { formatTable } from "../table";

export interface SheetTabOptions {
  companiesTab: string;
  resourcesTab: string;
  applicationsTab: string;
}

async function load(file: string): Promise<SheetTab[]> {
  const path = userPath(file);
  if (!existsSync(path)) throw new Error(`file not found: ${path} (download the sheet as .xlsx: File → Download → Microsoft Excel)`);
  return readWorkbook(path);
}

/** `sheet:inspect --file`: tabs, headers, and how headers map to fields. */
export async function sheetInspectCommand(o: { file: string } & SheetTabOptions): Promise<number> {
  const tabs = await load(o.file);
  console.log(formatTable(tabs.map((t) => ({ tab: t.name, rows: t.rows.length, headers: t.headers.length })), ["tab", "rows", "headers"]));

  const specs = [
    [o.companiesTab, COMPANY_FIELDS, COMPANY_IGNORED],
    [o.resourcesTab, RESOURCE_FIELDS, []],
    [o.applicationsTab, APPLICATION_FIELDS, []],
  ] as const;
  for (const [name, spec, ignored] of specs) {
    const tab = findTab(tabs, name);
    console.log(`\n== ${name} ${tab ? `(tab "${tab.name}")` : "— NOT FOUND (use --*-tab to set the name)"}`);
    if (!tab) continue;
    const cols = resolveColumns(tab.headers, spec as Record<string, readonly string[]>, ignored);
    const first = tab.rows[0]?.cells ?? {};
    const rows = tab.headers.map((h) => {
      const field = Object.entries(cols.fields).find(([, header]) => header === h)?.[0];
      const c = first[h];
      return {
        header: h,
        field: field ?? (cols.unmapped.includes(h) ? "(extra / unmapped)" : "(ignored)"),
        sample: c?.hyperlink && c.hyperlink !== c.text ? `${c.text} → ${c.hyperlink}` : c?.date ? c.date.toISOString().slice(0, 10) : (c?.text ?? ""),
      };
    });
    console.log(formatTable(rows, ["header", "field", "sample"], 60));
    const missing = Object.keys(spec).filter((f) => !(f in cols.fields));
    if (missing.length) console.log(`fields without a column: ${missing.join(", ")}`);
  }
  return 0;
}

/** `seed [--file <xlsx>] [--dry-run]` (root: `pnpm db:seed`) */
export async function seedCommand(o: { file?: string; dryRun: boolean } & SheetTabOptions): Promise<number> {
  const tabs = o.file ? await load(o.file) : undefined;
  const names: TabNames = { companies: o.companiesTab, resources: o.resourcesTab, applications: o.applicationsTab };
  return withWorker(async ({ db }) => {
    const report = await seedDatabase(db, { tabs, names, dryRun: o.dryRun });
    console.log(report.dryRun ? "DRY RUN — rolled back, nothing written\n" : "Seed committed\n");
    console.log(`settings: ${report.settings.length ? `inserted ${report.settings.join(", ")}` : "already present"}`);
    if (!report.sheet) {
      console.log("sheet: skipped (pass --file <sheet.xlsx> to import Companies, Resources and Applications)");
      return 0;
    }
    printReport(report.sheet);
    return report.sheet.missingTabs.length ? 1 : 0;
  });
}

export function printReport(r: ImportReport): void {
  console.log("");
  const row = (what: string, c: { inserted: number; updated: number; unchanged: number; skipped: number }, extra = "") => ({ what, ...c, extra });
  console.log(
    formatTable(
      [
        row("companies", r.companies),
        row("resources", r.resources),
        row("sources", r.sources, `${r.sources.manual} manual`),
        row("applications", r.applications, `${r.applications.linkedToCompany} linked to a company`),
      ],
      ["what", "inserted", "updated", "unchanged", "skipped", "extra"],
    ),
  );
  if (r.missingTabs.length) console.log(`\nMissing tabs: ${r.missingTabs.join(", ")} (set --companies-tab / --resources-tab / --applications-tab)`);
  if (r.problems.length) {
    console.log(`\nProblems (${r.problems.length}):`);
    console.log(formatTable(r.problems, ["tab", "row", "message"], 90));
  }
}
