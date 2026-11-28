import { eq, sql } from "drizzle-orm";
import { companies, resources } from "../schema/index";
import type { Db } from "../client";
import type { DbOrTx } from "../types";
import { ConflictError } from "./errors";
import { ensureOwnerSource } from "./sources";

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

/** A career URL we can scan (LinkedIn pages are out of scope → `manual`). */
const scannable = (url: string | null | undefined) => !!url && !/(^|\.)linkedin\.com/i.test(safeHost(url));
function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

async function nameTaken(db: DbOrTx, name: string, exceptId?: string): Promise<boolean> {
  const [row] = await db.select({ id: companies.id }).from(companies).where(eq(sql`lower(${companies.name})`, name.toLowerCase()));
  return !!row && row.id !== exceptId;
}

/** Add company (UI): the company plus its main source. ConflictError on a duplicate name. */
export async function createCompany(db: Db, input: CompanyInput): Promise<{ id: string; sourceId: string }> {
  return db.transaction(async (tx) => {
    const name = input.name.trim();
    if (await nameTaken(tx, name)) throw new ConflictError(`a company named "${name}" already exists`);
    const [row] = await tx.insert(companies).values({ ...input, name }).returning({ id: companies.id });
    const url = input.careerUrl?.trim() || null;
    const source = await ensureOwnerSource(tx, {
      ownerType: "company",
      ownerId: row!.id,
      ownerName: name,
      url,
      status: scannable(url) ? "unconfigured" : "manual",
    });
    return { id: row!.id, sourceId: source.id };
  });
}

export type CompanyPatch = Partial<Omit<CompanyInput, "name">> & { name?: string; archived?: boolean };

/**
 * Edit a company. A changed career URL re-points its main source and resets the config
 * (docs/data-model.md → sources). Returns false when the company doesn't exist.
 */
export async function updateCompany(db: Db, id: string, patch: CompanyPatch): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(companies).where(eq(companies.id, id)).for("update");
    if (!existing) return false;
    const name = patch.name?.trim();
    if (name && name.toLowerCase() !== existing.name.toLowerCase() && (await nameTaken(tx, name, id))) {
      throw new ConflictError(`a company named "${name}" already exists`);
    }
    const changes = changedFields(existing, { ...patch, ...(name ? { name } : {}) });
    if (Object.keys(changes).length) await tx.update(companies).set(changes).where(eq(companies.id, id));
    if (patch.careerUrl !== undefined && (patch.careerUrl?.trim() || null) !== existing.careerUrl) {
      const url = patch.careerUrl?.trim() || null;
      await ensureOwnerSource(tx, {
        ownerType: "company",
        ownerId: id,
        ownerName: name ?? existing.name,
        url,
        status: scannable(url) ? "unconfigured" : "manual",
      });
    }
    return true;
  });
}
