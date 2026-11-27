import type { ApplicationInput, CompanyInput, ResourceInput } from "@job-radar/db";
import { APPLICATION_FIELDS, COMPANY_FIELDS, COMPANY_IGNORED, RESOURCE_FIELDS, resolveColumns, type ColumnMap } from "./fields";
import type { Cell, SheetRow } from "./readXlsx";
import { cellUrl, isLinkedIn, jobLinkOf, mapStatus, parseBool, parseSheetDate, textOf } from "./values";

export interface Mapped<T> {
  record: T | null;
  problems: string[];
}

type CompanyFields = keyof typeof COMPANY_FIELDS;
type ResourceFields = keyof typeof RESOURCE_FIELDS;
type ApplicationFields = keyof typeof APPLICATION_FIELDS;

export const companyColumns = (headers: readonly string[]) => resolveColumns(headers, COMPANY_FIELDS, COMPANY_IGNORED);
export const resourceColumns = (headers: readonly string[]) => resolveColumns(headers, RESOURCE_FIELDS);
export const applicationColumns = (headers: readonly string[]) => resolveColumns(headers, APPLICATION_FIELDS);

const get = <F extends string>(row: SheetRow, cols: ColumnMap<F>, f: F): Cell | undefined => {
  const h = cols.fields[f];
  return h ? row.cells[h] : undefined;
};

export interface CompanyRecord {
  company: CompanyInput & { name: string };
  /** URL for the company's main source (career page), or null. */
  sourceUrl: string | null;
  sourceStatus: "unconfigured" | "manual";
}

export function mapCompanyRow(row: SheetRow, cols: ColumnMap<CompanyFields>): Mapped<CompanyRecord> {
  const name = textOf(get(row, cols, "name"));
  if (!name) return { record: null, problems: ["no company name"] };
  const careerUrl = cellUrl(get(row, cols, "careerUrl"));
  const careerText = textOf(get(row, cols, "careerUrl"));
  const problems = careerText && !careerUrl ? [`career page is not a URL: "${careerText}"`] : [];
  return {
    record: {
      company: {
        name,
        careerUrl,
        linkedinUrl: cellUrl(get(row, cols, "linkedinUrl")) ?? textOf(get(row, cols, "linkedinUrl")),
        size: textOf(get(row, cols, "size")),
        interest: textOf(get(row, cols, "interest")),
        recruiterContact: cellUrl(get(row, cols, "recruiterContact")) ?? textOf(get(row, cols, "recruiterContact")),
        techContact: cellUrl(get(row, cols, "techContact")) ?? textOf(get(row, cols, "techContact")),
        personalLetter: textOf(get(row, cols, "personalLetter")),
        notes: textOf(get(row, cols, "notes")),
      },
      sourceUrl: careerUrl,
      sourceStatus: !careerUrl || isLinkedIn(careerUrl) ? "manual" : "unconfigured",
    },
    problems,
  };
}

export interface ResourceRecord {
  resource: ResourceInput & { name: string };
  sourceUrl: string | null;
  sourceStatus: "unconfigured" | "manual";
}

export function mapResourceRow(row: SheetRow, cols: ColumnMap<ResourceFields>, headers: readonly string[]): Mapped<ResourceRecord> {
  // URL column by alias, else the first column whose value looks like a URL.
  let url = cellUrl(get(row, cols, "url"));
  if (!url) {
    for (const h of headers) {
      if (h === cols.fields.name) continue;
      url = cellUrl(row.cells[h]);
      if (url) break;
    }
  }
  if (!url) url = cellUrl(get(row, cols, "name"));
  // No name: fall back to the link's domain (e.g. "recruiterforge.com").
  const problems: string[] = [];
  let name = textOf(get(row, cols, "name"));
  if (!name && url) {
    name = new URL(url).host.replace(/^www\./, "");
    problems.push(`no resource name; using "${name}"`);
  }
  if (!name) return { record: null, problems: ["no resource name and no link"] };
  // resources has no `extra`: other columns (e.g. "Relevancr", "Location") become note lines.
  const noteLines = [
    textOf(get(row, cols, "notes")),
    ...cols.unmapped.map((h) => {
      const v = textOf(row.cells[h]);
      return v && !cellUrl(row.cells[h]) ? `${h}: ${v}` : null;
    }),
  ].filter((l): l is string => !!l);
  return {
    record: {
      resource: { name, url, kind: textOf(get(row, cols, "kind")), notes: noteLines.join("\n") || null },
      sourceUrl: url,
      sourceStatus: !url || isLinkedIn(url) ? "manual" : "unconfigured",
    },
    problems,
  };
}

export function mapApplicationRow(row: SheetRow, cols: ColumnMap<ApplicationFields>): Mapped<ApplicationInput> {
  const problems: string[] = [];
  const rawCompany = textOf(get(row, cols, "companyName"));
  const position = textOf(get(row, cols, "position"));
  // Blank row (e.g. only a date or pre-filled checkboxes): skip silently.
  if (!rawCompany && !position) return { record: null, problems: [] };
  // Aggregator/LinkedIn postings often have no hiring company in the sheet; keep the row anyway.
  const resource = textOf(get(row, cols, "resource"));
  const companyName = rawCompany ?? `Unknown (via ${resource ?? "unknown source"})`;
  if (!rawCompany) problems.push(`no company name; imported as "${companyName}"`);

  const dateCell = get(row, cols, "appliedOn");
  const appliedOn = parseSheetDate(dateCell);
  if (!appliedOn) return { record: null, problems: [`unreadable Date "${dateCell?.text ?? ""}"`] };

  const extra: Record<string, string> = {};
  for (const h of cols.unmapped) {
    const c = row.cells[h];
    const v = c?.hyperlink ?? (c?.date ? parseSheetDate(c) : null) ?? c?.text;
    if (v) extra[h] = v;
  }

  const statusText = textOf(get(row, cols, "status"));
  const { status, known } = mapStatus(statusText);
  // Keep the sheet's own wording whenever it isn't literally the enum value (e.g. "Requested", "Stoped").
  if (statusText && statusText.toLowerCase().replace(/\s+/g, "_") !== status) extra[cols.fields.status ?? "Status"] = statusText;
  if (!known) problems.push(`unknown status "${statusText}" → applied (kept in extra)`);

  const date = (f: ApplicationFields) => {
    const c = get(row, cols, f);
    const d = parseSheetDate(c);
    if (!d && c?.text) problems.push(`unreadable ${cols.fields[f]} "${c.text}"`);
    return d;
  };

  if (!position) problems.push("no position; imported as \"(unknown position)\"");
  return {
    record: {
      appliedOn,
      verdict: textOf(get(row, cols, "verdict")),
      companyName,
      resource,
      position: position ?? "(unknown position)",
      jobLink: jobLinkOf(get(row, cols, "jobLink")),
      status,
      needFollowUp: parseBool(get(row, cols, "needFollowUp")),
      targetSalary: textOf(get(row, cols, "targetSalary")),
      contactPerson: cellUrl(get(row, cols, "contactPerson")) ?? textOf(get(row, cols, "contactPerson")),
      hasTestTask: parseBool(get(row, cols, "hasTestTask")),
      startDate: date("startDate"),
      prescreeningDate: date("prescreeningDate"),
      hrCallDate: date("hrCallDate"),
      techInterviewDate: date("techInterviewDate"),
      extra,
      notes: textOf(get(row, cols, "notes")),
    },
    problems,
  };
}
