import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { AppliedJobRef, DigestCandidate, NormalizedJob, StoredJobLite } from "@job-radar/core";
import { companies, jobs, type Triage } from "../schema/index";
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

/** Open jobs not marked applied yet (input to applied matching). */
export async function listUnappliedOpenJobs(db: DbOrTx): Promise<AppliedJobRef[]> {
  return db
    .select({ id: jobs.id, url: jobs.url, companyName: jobs.companyName, title: jobs.title })
    .from(jobs)
    .where(and(eq(jobs.state, "open"), eq(jobs.applied, false)));
}

/**
 * Digest candidates (docs/pipeline.md step 11): open, not notified, not applied, untriaged.
 * The score threshold is applied by core `buildDigest` (lower-scored jobs are counted, then marked notified).
 */
export async function listDigestCandidates(db: DbOrTx): Promise<DigestCandidate[]> {
  return db
    .select({
      id: jobs.id,
      companyName: jobs.companyName,
      companyId: jobs.companyId,
      interest: companies.interest,
      size: companies.size,
      title: jobs.title,
      url: jobs.url,
      location: jobs.location,
      filter: jobs.filter,
      score: jobs.score,
      firstSeenAt: jobs.firstSeenAt,
    })
    .from(jobs)
    .leftJoin(companies, eq(jobs.companyId, companies.id))
    .where(and(eq(jobs.state, "open"), isNull(jobs.notifiedAt), eq(jobs.applied, false), eq(jobs.triage, "new")))
    .orderBy(asc(jobs.firstSeenAt), asc(jobs.id));
}

/** After a digest message was delivered. Only sets jobs that weren't notified yet. */
export async function markJobsNotified(db: DbOrTx, ids: readonly string[], now: Date): Promise<void> {
  for (const part of chunk(ids)) {
    await db
      .update(jobs)
      .set({ notifiedAt: now, updatedAt: now })
      .where(and(inArray(jobs.id, [...part]), isNull(jobs.notifiedAt)));
  }
}

export interface JobPatch {
  triage?: Triage;
  /** null clears the note. */
  notes?: string | null;
}

const triageFields = (triage: Triage, now: Date) => ({ triage, triagedAt: triage === "new" ? null : now });

/** Triage and notes from the UI. Returns false when the job doesn't exist. */
export async function updateJob(db: DbOrTx, id: string, patch: JobPatch, now: Date): Promise<boolean> {
  const set = {
    ...(patch.triage !== undefined ? triageFields(patch.triage, now) : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    updatedAt: now,
  };
  const rows = await db.update(jobs).set(set).where(eq(jobs.id, id)).returning({ id: jobs.id });
  return rows.length > 0;
}

/** Bulk triage (Jobs table). Returns the number of jobs changed. */
export async function setTriage(db: DbOrTx, ids: readonly string[], triage: Triage, now: Date): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db
    .update(jobs)
    .set({ ...triageFields(triage, now), updatedAt: now })
    .where(inArray(jobs.id, [...ids]))
    .returning({ id: jobs.id });
  return rows.length;
}
