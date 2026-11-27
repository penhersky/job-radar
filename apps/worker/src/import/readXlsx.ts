import ExcelJS from "exceljs";

export interface Cell {
  /** Display text, trimmed. */
  text: string;
  /** Link behind the cell (hyperlink or =HYPERLINK formula), if any. */
  hyperlink?: string;
  /** Real date value (Excel date cell), if any. */
  date?: Date;
  /** Boolean value (checkbox), if any. */
  bool?: boolean;
}

export interface SheetRow {
  /** 1-based spreadsheet row number, for problem reports. */
  rowNumber: number;
  /** Cells keyed by the original header text. */
  cells: Record<string, Cell>;
}

export interface SheetTab {
  name: string;
  headers: string[];
  rows: SheetRow[];
}

const HYPERLINK_FORMULA = /^HYPERLINK\(\s*"([^"]+)"/i;

function toCell(cell: ExcelJS.Cell): Cell {
  const v = cell.value as unknown;
  const out: Cell = { text: (cell.text ?? "").toString().trim() };
  if (v instanceof Date) out.date = v;
  else if (typeof v === "boolean") out.bool = v;
  else if (v && typeof v === "object") {
    const o = v as { hyperlink?: string; formula?: string; result?: unknown; text?: unknown };
    if (typeof o.hyperlink === "string") out.hyperlink = o.hyperlink;
    if (typeof o.formula === "string") {
      const m = o.formula.match(HYPERLINK_FORMULA);
      if (m) out.hyperlink = m[1];
      if (o.result instanceof Date) out.date = o.result;
      if (typeof o.result === "boolean") out.bool = o.result;
    }
  }
  if (!out.hyperlink && cell.hyperlink) out.hyperlink = cell.hyperlink;
  return out;
}

/** Read every worksheet: first non-empty row = headers; empty rows skipped. */
export async function readWorkbook(path: string): Promise<SheetTab[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const tabs: SheetTab[] = [];

  wb.eachSheet((ws) => {
    let headerRow: ExcelJS.Row | undefined;
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (!headerRow && row.values && (row.values as unknown[]).some((x) => x !== null && x !== undefined && String(x).trim() !== "")) {
        headerRow = row;
      }
    });
    if (!headerRow) {
      tabs.push({ name: ws.name, headers: [], rows: [] });
      return;
    }

    const headers: { col: number; name: string }[] = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
      const name = (cell.text ?? "").toString().trim();
      if (name) headers.push({ col, name: headers.some((h) => h.name === name) ? `${name} (${col})` : name });
    });

    const rows: SheetRow[] = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber <= headerRow!.number) return;
      const cells: Record<string, Cell> = {};
      let any = false;
      for (const h of headers) {
        const c = toCell(row.getCell(h.col));
        // An unticked checkbox alone doesn't make a row non-empty (the sheet pre-fills them).
        if (c.text && c.text.toLowerCase() !== "false") any = true;
        if (c.hyperlink || c.date || c.bool === true) any = true;
        cells[h.name] = c;
      }
      if (any) rows.push({ rowNumber, cells });
    });
    tabs.push({ name: ws.name, headers: headers.map((h) => h.name), rows });
  });
  return tabs;
}
