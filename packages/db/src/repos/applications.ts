import { and, eq, isNull, sql } from "drizzle-orm";
import { tryNormalizeUrl, type AppliedApplicationRef, type AppliedMatch } from "@job-radar/core";
import { applications, companies, jobs, type AppStatus } from "../schema/index";
import type { Db } from "../client";
import type { DbOrTx } from "../types";
import type { UpsertOutcome } from "./companies";
import { ConflictError } from "./errors";
import { chunk, valuesTable } from "./values";

export interface ApplicationInput {
  appliedOn: string;
  verdict?: string | null;
  companyId?: string | null;
  companyName: string;
  resource?: string | null;
  position: string;
  jobLink?: string | null;
  status: AppStatus;
  needFollowUp?: boolean;
  targetSalary?: string | null;
  contactPerson?: string | null;
  hasTestTask?: boolean;
  startDate?: string | null;
  prescreeningDate?: string | null;
  hrCallDate?: string | null;
  techInterviewDate?: string | null;
  extra?: Record<string, string>;
  notes?: string | null;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Upsert key: (normalized `job_link`, applied_on), else (lower(company_name), lower(position), applied_on).
 * The date is part of the key because the sheet has separate entries for the same posting on different days.
 * Used by the sheet import.
 */
export async function upsertApplication(db: DbOrTx, input: ApplicationInput): Promise<{ id: string; outcome: UpsertOutcome }> {
  const where = input.jobLink
    ? and(eq(applications.jobLink, input.jobLink), eq(applications.appliedOn, input.appliedOn))
    : and(
        eq(sql`lower(${applications.companyName})`, input.companyName.toLowerCase()),
        eq(sql`lower(${applications.position})`, input.position.toLowerCase()),
        eq(applications.appliedOn, input.appliedOn),
      );
  const [existing] = await db.select().from(applications).where(where).limit(1);
  if (!existing) {
    const [row] = await db.insert(applications).values(input).returning({ id: applications.id });
    return { id: row!.id, outcome: "inserted" };
  }
  const changes: Partial<ApplicationInput> = {};
  for (const [k, v] of Object.entries(input) as [keyof ApplicationInput, unknown][]) {
    if (v === undefined) continue;
    if (!sameJson((existing as Record<string, unknown>)[k], v)) (changes as Record<string, unknown>)[k] = v;
  }
  if (Object.keys(changes).length === 0) return { id: existing.id, outcome: "unchanged" };
  await db.update(applications).set(changes).where(eq(applications.id, existing.id));
  return { id: existing.id, outcome: "updated" };
}

/** What applied matching (core `matchApplied`) needs from every application. */
export async function listApplicationsForMatching(db: DbOrTx): Promise<AppliedApplicationRef[]> {
  return db
    .select({
      id: applications.id,
      jobLink: applications.jobLink,
      companyName: applications.companyName,
      position: applications.position,
      jobId: applications.jobId,
    })
    .from(applications);
}

/**
 * Apply matches: `jobs.applied = true`, and link `applications.job_id` where it's still empty
 * and no other application holds that job (the column is unique).
 */
export async function markJobsApplied(db: DbOrTx, matches: readonly AppliedMatch[], now: Date): Promise<void> {
  for (const part of chunk(matches)) {
    const v = valuesTable("v", { id: "uuid" }, part, (m) => [m.jobId]);
    await db.execute(sql`update ${jobs} set applied = true, updated_at = ${now.toISOString()}::timestamptz from ${v} where ${jobs.id} = v.id`);
  }
  for (const m of matches) {
    if (!m.applicationId) continue;
    await db
      .update(applications)
      .set({ jobId: m.jobId })
      .where(
        and(
          eq(applications.id, m.applicationId),
          isNull(applications.jobId),
          sql`not exists (select 1 from ${applications} a2 where a2.job_id = ${m.jobId})`,
        ),
      );
  }
}

/**
 * Inbox → Apply: a `draft` application for the job (applied_on = `today`, company, position, link,
 * job_id), and the job becomes `triage = apply`, `applied = true`. Null when the job doesn't exist;
 * ConflictError when an application already holds this job.
 */
export async function createApplicationFromJob(db: Db, jobId: string, today: string, now: Date): Promise<{ id: string } | null> {
  return db.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for("update");
    if (!job) return null;
    const [linked] = await tx.select({ id: applications.id }).from(applications).where(eq(applications.jobId, jobId));
    if (linked) throw new ConflictError("this job already has an application");
    const [row] = await tx
      .insert(applications)
      .values({
        appliedOn: today,
        companyId: job.companyId,
        companyName: job.companyName,
        position: job.title,
        jobLink: job.url,
        jobId,
        status: "draft",
      })
      .returning({ id: applications.id });
    await tx.update(jobs).set({ triage: "apply", triagedAt: now, applied: true, updatedAt: now }).where(eq(jobs.id, jobId));
    return { id: row!.id };
  });
}

/**
 * Undo Apply: only for a `draft` application that is linked to a job. Deletes it and puts the job
 * back in the inbox. Null when the application doesn't exist; ConflictError when it can't be undone.
 */
export async function undoApplicationFromJob(db: Db, applicationId: string, now: Date): Promise<{ jobId: string } | null> {
  return db.transaction(async (tx) => {
    const [app] = await tx.select().from(applications).where(eq(applications.id, applicationId)).for("update");
    if (!app) return null;
    if (app.status !== "draft" || !app.jobId) throw new ConflictError("only a draft application created from a job can be undone");
    await tx.delete(applications).where(eq(applications.id, applicationId));
    await tx.update(jobs).set({ triage: "new", triagedAt: null, applied: false, updatedAt: now }).where(eq(jobs.id, app.jobId));
    return { jobId: app.jobId };
  });
}

export async function getApplication(db: DbOrTx, id: string) {
  const [row] = await db.select().from(applications).where(eq(applications.id, id));
  return row ?? null;
}
export type ApplicationRow = NonNullable<Awaited<ReturnType<typeof getApplication>>>;

async function companyIdByName(db: DbOrTx, name: string): Promise<string | null> {
  const [row] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(sql`lower(${companies.name})`, name.trim().toLowerCase()));
  return row?.id ?? null;
}

/** "Add application" (UI) for a job found elsewhere. Links the company by name when no id is given. */
export async function createApplication(db: DbOrTx, input: ApplicationInput): Promise<{ id: string }> {
  const companyName = input.companyName.trim();
  const companyId = input.companyId ?? (await companyIdByName(db, companyName));
  const jobLink = input.jobLink === undefined ? undefined : tryNormalizeUrl(input.jobLink ?? undefined);
  const [row] = await db
    .insert(applications)
    .values({ ...input, companyName, companyId, jobLink })
    .returning({ id: applications.id });
  return { id: row!.id };
}

/** Editable fields; `extra` (unmapped sheet columns) stays read-only. */
export type ApplicationPatch = Partial<Omit<ApplicationInput, "extra">>;

/**
 * Edit an application. A new company name without an id is linked by name.
 * Returns false when the application doesn't exist.
 */
export async function updateApplication(db: DbOrTx, id: string, patch: ApplicationPatch): Promise<boolean> {
  const changes: ApplicationPatch = { ...patch };
  if (patch.companyName !== undefined) {
    changes.companyName = patch.companyName.trim();
    if (patch.companyId === undefined) changes.companyId = await companyIdByName(db, changes.companyName);
  }
  if (patch.jobLink !== undefined) changes.jobLink = tryNormalizeUrl(patch.jobLink ?? undefined);
  const rows = await db
    .update(applications)
    .set(changes)
    .where(eq(applications.id, id))
    .returning({ id: applications.id });
  return rows.length > 0;
}
