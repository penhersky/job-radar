import type { NormalizedJob, StoredJobLite } from "./types";

export interface SeenUpdate {
  key: string;
  title: string;
  location: string | null;
}

export interface JobDiff {
  /** Keys not stored yet (still to be filtered). */
  newJobs: NormalizedJob[];
  /** Open and present: last_seen_at = now, missed_runs = 0, title/location refreshed. */
  seen: SeenUpdate[];
  /** Closed but present again: reopen (state open, missed_runs 0, closed_at null), no new notification. */
  reopened: SeenUpdate[];
  /** Open, absent from a trusted source, not yet closed: missed_runs = value. */
  missing: { key: string; missedRuns: number }[];
  /** Open, absent from a trusted source for the 2nd run: state closed, closed_at = now. */
  closed: { key: string; missedRuns: number }[];
}

/** Runs absent (from a trusted source) before a job is closed. */
export const CLOSE_AFTER_MISSED_RUNS = 2;

/**
 * Diff the stored jobs of the sources in this run against what they returned now.
 * `trusted` = sources whose result may close jobs (docs/pipeline.md step 5).
 */
export function diffJobs(
  stored: readonly StoredJobLite[],
  current: readonly NormalizedJob[],
  trusted: ReadonlySet<string>,
): JobDiff {
  const storedByKey = new Map(stored.map((s) => [s.key, s]));
  const currentKeys = new Set<string>();
  const diff: JobDiff = { newJobs: [], seen: [], reopened: [], missing: [], closed: [] };

  for (const job of current) {
    currentKeys.add(job.key);
    const prev = storedByKey.get(job.key);
    const update = { key: job.key, title: job.title, location: job.location ?? null };
    if (!prev) diff.newJobs.push(job);
    else if (prev.state === "closed") diff.reopened.push(update);
    else diff.seen.push(update);
  }

  for (const s of stored) {
    if (s.state !== "open" || currentKeys.has(s.key) || !trusted.has(s.sourceId)) continue;
    const missedRuns = s.missedRuns + 1;
    (missedRuns >= CLOSE_AFTER_MISSED_RUNS ? diff.closed : diff.missing).push({ key: s.key, missedRuns });
  }

  return diff;
}
