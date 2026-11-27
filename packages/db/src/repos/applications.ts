import { and, eq, isNull, sql } from "drizzle-orm";
import type { AppliedApplicationRef, AppliedMatch } from "@job-radar/core";
import { applications, jobs, type AppStatus } from "../schema/index";
import type { DbOrTx } from "../types";
import type { UpsertOutcome } from "./companies";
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
