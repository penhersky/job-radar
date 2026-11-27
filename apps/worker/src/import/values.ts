import { tryNormalizeUrl } from "@job-radar/core";
import type { AppStatus } from "@job-radar/db";
import type { Cell } from "./readXlsx";

const pad = (n: number) => String(n).padStart(2, "0");

/** Placeholders the sheet uses for "nothing here". */
const EMPTY = new Set(["", "-", "—", "–", "n/a", "na"]);

/** Text or null for empty / placeholder values. */
export const textOf = (c: Cell | undefined): string | null => {
  const t = c?.text?.trim() ?? "";
  return EMPTY.has(t.toLowerCase()) ? null : t;
};

/**
 * `YYYY-MM-DD` from an Excel date cell or text (`dd.MM.yyyy`, `d.M.yy`, `dd/MM/yyyy`, `yyyy-MM-dd`).
 * Excel date-only cells arrive as UTC midnight, so UTC parts are used.
 */
export function parseSheetDate(c: Cell | undefined): string | null {
  if (!c) return null;
  if (c.date && !Number.isNaN(c.date.getTime())) {
    return `${c.date.getUTCFullYear()}-${pad(c.date.getUTCMonth() + 1)}-${pad(c.date.getUTCDate())}`;
  }
  const t = c.text.trim();
  let m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/);
  if (m) {
    const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(year, Number(m[2]), Number(m[1]));
  }
  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

function validDate(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

const TRUE = new Set(["true", "yes", "y", "1", "x", "+", "✓", "✔", "так", "да"]);

export function parseBool(c: Cell | undefined): boolean {
  if (!c) return false;
  if (c.bool !== undefined) return c.bool;
  return TRUE.has(c.text.trim().toLowerCase());
}

const looksLikeUrl = (s: string) => /^(https?:\/\/|www\.)/i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s);

/** Prefer the hyperlink behind the cell; else the text if it looks like a URL. Returns an absolute http(s) URL. */
export function cellUrl(c: Cell | undefined): string | null {
  if (!c) return null;
  const candidates = [c.hyperlink, c.text].filter((s): s is string => !!s && looksLikeUrl(s.trim()));
  for (const raw of candidates) {
    const s = raw.trim();
    const abs = /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, "")}`;
    try {
      const u = new URL(abs);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      const s = u.toString();
      // "https://acme.com/" → "https://acme.com"; deeper paths are kept as written.
      return u.pathname === "/" && !u.search && !u.hash ? s.replace(/\/$/, "") : s;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/** Normalized job link (tracking params dropped), for matching applications to jobs. */
export const jobLinkOf = (c: Cell | undefined): string | null => tryNormalizeUrl(cellUrl(c) ?? undefined);

export const isLinkedIn = (url: string | null) => !!url && /(^|\.)linkedin\.com$/i.test(safeHost(url));

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

const STATUS: Record<string, AppStatus> = {
  "": "applied",
  applied: "applied",
  sent: "applied",
  // Values seen in the real sheet (2026-11-27): Requested, skiped, Stoped, In progress, Rejected.
  requested: "applied",
  stoped: "withdrawn",
  stopped: "withdrawn",
  "in progress": "screening",
  draft: "draft",
  skiped: "skipped",
  skipped: "skipped",
  skip: "skipped",
  screening: "screening",
  prescreening: "screening",
  "pre-screening": "screening",
  "hr call": "screening",
  "tech interview": "tech_interview",
  "technical interview": "tech_interview",
  interview: "tech_interview",
  "test task": "test_task",
  "test": "test_task",
  "home task": "test_task",
  final: "final",
  "final interview": "final",
  offer: "offer",
  rejected: "rejected",
  reject: "rejected",
  refused: "rejected",
  declined: "rejected",
  withdrawn: "withdrawn",
  withdraw: "withdrawn",
};

/** Sheet `Staus` → app_status. Unknown values map to `applied` and are reported (`known: false`). */
export function mapStatus(raw: string | null): { status: AppStatus; known: boolean } {
  const key = (raw ?? "").trim().toLowerCase().replace(/[_\s]+/g, " ");
  const status = STATUS[key] ?? STATUS[key.replace(/ /g, "_")];
  if (status) return { status, known: true };
  const direct = key.replace(/ /g, "_");
  const all: AppStatus[] = ["draft", "applied", "screening", "tech_interview", "test_task", "final", "offer", "rejected", "withdrawn", "skipped"];
  if ((all as string[]).includes(direct)) return { status: direct as AppStatus, known: true };
  return { status: "applied", known: false };
}
