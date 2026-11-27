import { inArray, sql } from "drizzle-orm";
import type { NormalizedJob, StoredJobLite } from "@job-radar/core";
import { jobs } from "../schema/index";
import type { DbOrTx } from "../types";
import { chunk, valuesTable } from "./values";

/** postgres.js can't bind a Date inside raw sql; send ISO text cast to timestamptz. */
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** What diff needs, for the sources in this run. */
export async function listStoredJobsLite(db: DbOrTx, sourceIds: readonly string[]): Promise<StoredJobLite[]> {
  if (sourceIds.length === 0) return [];
  return db
    .select({
      key: jobs.key,
      sourceId: jobs.sourceId,
      state: jobs.state,
      missedRuns: jobs.missedRuns,
      title: jobs.title,
      location: jobs.location,
    })
    .from(jobs)
    .where(inArray(jobs.sourceId, [...sourceIds]));
}

export interface NewJobRow {
  job: NormalizedJob;
  companyId: string | null;
  filter: "pass" | "review";
  filterReason: string;
}

const toDate = (s: string | undefined): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Insert new jobs; `ON CONFLICT (key) DO NOTHING` guards against races. Returns the inserted keys. */
export async function insertNewJobs(db: DbOrTx, rows: readonly NewJobRow[], now: Date): Promise<string[]> {
  const inserted: string[] = [];
  for (const part of chunk(rows, 200)) {
    const result = await db
      .insert(jobs)
      .values(
        part.map(({ job, companyId, filter, filterReason }) => ({
          key: job.key,
          sourceId: job.sourceId,
          companyId,
          companyName: job.companyName,
          title: job.title,
          location: job.location ?? null,
          workplace: job.workplace,
          department: job.department ?? null,
          employmentType: job.employmentType ?? null,
          salary: job.salary ?? null,
          url: job.url,
          descriptionText: job.descriptionText ?? null,
          postedAt: toDate(job.postedAt),
          firstSeenAt: now,
          lastSeenAt: now,
          filter,
          filterReason: filterReason.slice(0, 500),
        })),
      )
      .onConflictDoNothing({ target: jobs.key })
      .returning({ key: jobs.key });
    inserted.push(...result.map((r) => r.key));
  }
  return inserted;
}

export interface SeenRow {
  key: string;
  title: string;
  location: string | null;
}

/** Present again: last_seen_at = now, missed_runs = 0, refresh title/location. */
export async function markJobsSeen(db: DbOrTx, rows: readonly SeenRow[], now: Date): Promise<void> {
  for (const part of chunk(rows)) {
    const v = valuesTable("v", { key: "text", title: "text", location: "text" }, part, (r) => [r.key, r.title, r.location]);
    await db.execute(sql`
      update ${jobs} set last_seen_at = ${ts(now)}, missed_runs = 0, title = v.title, location = v.location, updated_at = ${ts(now)}
      from ${v} where ${jobs.key} = v.key`);
  }
}

/** Closed job reappeared: reopen without a new notification. */
export async function reopenJobs(db: DbOrTx, rows: readonly SeenRow[], now: Date): Promise<void> {
  for (const part of chunk(rows)) {
    const v = valuesTable("v", { key: "text", title: "text", location: "text" }, part, (r) => [r.key, r.title, r.location]);
    await db.execute(sql`
      update ${jobs} set state = 'open', closed_at = null, last_seen_at = ${ts(now)}, missed_runs = 0,
        title = v.title, location = v.location, updated_at = ${ts(now)}
      from ${v} where ${jobs.key} = v.key`);
  }
}

/** Absent from a trusted source: bump missed_runs (and close when `close`). */
export async function markJobsMissing(
  db: DbOrTx,
  rows: readonly { key: string; missedRuns: number }[],
  now: Date,
  close: boolean,
): Promise<void> {
  for (const part of chunk(rows)) {
    const v = valuesTable("v", { key: "text", missed: "int" }, part, (r) => [r.key, r.missedRuns]);
    await db.execute(
      close
        ? sql`update ${jobs} set missed_runs = v.missed, state = 'closed', closed_at = ${ts(now)}, updated_at = ${ts(now)}
              from ${v} where ${jobs.key} = v.key`
        : sql`update ${jobs} set missed_runs = v.missed, updated_at = ${ts(now)} from ${v} where ${jobs.key} = v.key`,
    );
  }
}
