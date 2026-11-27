import { eq, sql } from "drizzle-orm";
import { companies, resources } from "../schema/index";
import type { DbOrTx } from "../types";

export type UpsertOutcome = "inserted" | "updated" | "unchanged";

export interface CompanyInput {
  name: string;
  careerUrl?: string | null;
  linkedinUrl?: string | null;
  size?: string | null;
  interest?: string | null;
  recruiterContact?: string | null;
  techContact?: string | null;
  personalLetter?: string | null;
  notes?: string | null;
}

export interface ResourceInput {
  name: string;
  url?: string | null;
  kind?: string | null;
  notes?: string | null;
}

/** Only the fields present in `input` (undefined = leave as is). */
function changedFields<T extends object>(existing: T, input: Partial<T>): Partial<T> {
  const changes: Partial<T> = {};
  for (const [k, v] of Object.entries(input) as [keyof T, T[keyof T]][]) {
    if (v !== undefined && existing[k] !== v) changes[k] = v;
  }
  return changes;
}

/** Upsert by `lower(name)`. */
export async function upsertCompanyByName(db: DbOrTx, input: CompanyInput): Promise<{ id: string; outcome: UpsertOutcome }> {
  const name = input.name.trim();
  const [existing] = await db.select().from(companies).where(eq(sql`lower(${companies.name})`, name.toLowerCase()));
  if (!existing) {
    const [row] = await db.insert(companies).values({ ...input, name }).returning({ id: companies.id });
    return { id: row!.id, outcome: "inserted" };
  }
  const changes = changedFields(existing, { ...input, name: undefined });
  if (Object.keys(changes).length === 0) return { id: existing.id, outcome: "unchanged" };
  await db.update(companies).set(changes).where(eq(companies.id, existing.id));
  return { id: existing.id, outcome: "updated" };
}

export async function upsertResourceByName(db: DbOrTx, input: ResourceInput): Promise<{ id: string; outcome: UpsertOutcome }> {
  const name = input.name.trim();
  const [existing] = await db.select().from(resources).where(eq(sql`lower(${resources.name})`, name.toLowerCase()));
  if (!existing) {
    const [row] = await db.insert(resources).values({ ...input, name }).returning({ id: resources.id });
    return { id: row!.id, outcome: "inserted" };
  }
  const changes = changedFields(existing, { ...input, name: undefined });
  if (Object.keys(changes).length === 0) return { id: existing.id, outcome: "unchanged" };
  await db.update(resources).set(changes).where(eq(resources.id, existing.id));
  return { id: existing.id, outcome: "updated" };
}

/** lower(name) → id, for linking applications and agency jobs. */
export async function companyIdsByName(db: DbOrTx): Promise<Map<string, string>> {
  const rows = await db.select({ id: companies.id, name: companies.name }).from(companies);
  return new Map(rows.map((r) => [r.name.toLowerCase(), r.id]));
}
