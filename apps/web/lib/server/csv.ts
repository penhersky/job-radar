import "server-only";
import { toCsv, type CsvColumn } from "@job-radar/core";
import { kyivToday } from "@/lib/format";

/**
 * A CSV download: UTF-8 with a BOM (so Excel picks the encoding; Google Sheets ignores it) and an
 * attachment name with today's Kyiv date, e.g. `jobs-2026-11-29.csv`.
 */
export function csvResponse<T>(name: string, columns: readonly CsvColumn<T>[], rows: Iterable<T>, now = new Date()): Response {
  return new Response(`\uFEFF${toCsv(columns, rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${kyivToday(now)}.csv"`,
    },
  });
}
