/** Plain-text table for CLI output. Cells are stringified, single-lined and truncated. */
export function formatTable<T extends object>(rows: readonly T[], columns: readonly (keyof T & string)[], maxWidth = 60): string {
  const cell = (v: unknown) => {
    const s = v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    const one = s.replace(/\s+/g, " ");
    return one.length > maxWidth ? `${one.slice(0, maxWidth - 1)}…` : one;
  };
  const body = rows.map((r) => columns.map((c) => cell(r[c])));
  const widths = columns.map((c, i) => Math.max(c.length, ...body.map((b) => b[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join(" | ").trimEnd();
  return [line([...columns]), widths.map((w) => "-".repeat(w)).join("-|-"), ...body.map(line)].join("\n");
}
