/** Display helpers. Every date is shown in Europe/Kyiv (docs/web-ui.md → UX details). */
export const TIME_ZONE = "Europe/Kyiv";

const toDate = (d: Date | string | number) => (d instanceof Date ? d : new Date(d));

/** "27 Nov 2026, 07:23" in Kyiv. */
export function formatDateTime(d: Date | string | number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(toDate(d));
}

/** Today's date in Kyiv as `YYYY-MM-DD`. */
export function kyivToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "2026-11-27 07:23" in Kyiv (CSV exports: sortable and read as a date by spreadsheets). */
export function kyivDateTime(d: Date | string | number): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(toDate(d));
}

/** "27 Nov 2026" in Kyiv. Accepts YYYY-MM-DD dates too. */
export function formatDate(d: Date | string): string {
  const date = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : toDate(d);
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" }).format(date);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "2 hours ago", "in 5 minutes", "just now". */
export function formatRelative(d: Date | string | number, now: Date = new Date()): string {
  const diff = toDate(d).getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < 45_000) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (abs >= ms || unit === "minute") return rtf.format(Math.round(diff / ms), unit);
  }
  return rtf.format(Math.round(diff / 60_000), "minute");
}

/** "1 m 05 s" for task timers and run durations. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "–";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} m ${String(s % 60).padStart(2, "0")} s`;
}

export type ScoreTone = "good" | "ok" | "low" | "none";

/** Score badge colors: ≥ 75 green, 60–74 amber, < 60 gray, none = "–". */
export function scoreTone(score: number | null | undefined): ScoreTone {
  if (score === null || score === undefined) return "none";
  if (score >= 75) return "good";
  if (score >= 60) return "ok";
  return "low";
}

/** "Medium (40-100)" → "Medium". */
export const shortSize = (size: string | null | undefined) => (size ? size.replace(/\s*\(.*\)\s*$/, "").trim() : "");

/** Host of a URL without `www.`, or the input when it isn't a URL. */
export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}
