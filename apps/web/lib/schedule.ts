/** The daily scan from .github/workflows/scan.yml: `23 5 * * *` (UTC). */
export const SCAN_CRON = { hourUtc: 5, minuteUtc: 23 } as const;

/** The next scheduled scan after `now`. */
export function nextScheduledScan(now: Date, cron: { hourUtc: number; minuteUtc: number } = SCAN_CRON): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), cron.hourUtc, cron.minuteUtc));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** "07:23" (or "tomorrow 07:23") in Kyiv. */
export function formatNextScan(now: Date): string {
  const next = nextScheduledScan(now);
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", ...opts }).format(d);
  const time = fmt(next, { hour: "2-digit", minute: "2-digit", hour12: false });
  const sameDay = fmt(next, { dateStyle: "short" }) === fmt(now, { dateStyle: "short" });
  return sameDay ? time : `tomorrow ${time}`;
}
