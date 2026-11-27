import { and, eq, sql } from "drizzle-orm";
import { applications, type AppStatus } from "../schema/index";
import type { DbOrTx } from "../types";
import type { UpsertOutcome } from "./companies";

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
 * Upsert key: normalized `job_link`, else (lower(company_name), lower(position), applied_on).
 * Used by the sheet import.
 */
export async function upsertApplication(db: DbOrTx, input: ApplicationInput): Promise<{ id: string; outcome: UpsertOutcome }> {
  const where = input.jobLink
    ? eq(applications.jobLink, input.jobLink)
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
