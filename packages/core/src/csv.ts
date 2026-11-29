// CSV for exports (RFC 4180): every field quoted, quotes doubled, CRLF line ends. Pure.

export type CsvValue = string | number | boolean | null | undefined;

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
}

/**
 * A cell that a spreadsheet would run as a formula (`=`, `+`, `@`, a tab or CR, or `-` not followed
 * by a digit or a space) gets a leading `'`. Scraped job titles end up in these files.
 */
function defuse(s: string): string {
  return /^[=+@\t\r]/.test(s) || /^-[^\d\s.]/.test(s) ? `'${s}` : s;
}

function cell(v: CsvValue): string {
  const s = v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v);
  return `"${defuse(s).replace(/"/g, '""')}"`;
}

export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: Iterable<T>): string {
  const lines = [columns.map((c) => cell(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => cell(c.value(row))).join(","));
  return `${lines.join("\r\n")}\r\n`;
}
