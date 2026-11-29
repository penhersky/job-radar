import { and, asc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { slugify, uniqueSlug, type AdapterType, type SourceRef, type SourceStatus } from "@job-radar/core";
import { companies, resources, sources, type ConfigOrigin } from "../schema/index";
import type { DbOrTx } from "../types";
import type { UpsertOutcome } from "./companies";

const ownerName = sql<string>`coalesce(${companies.name}, ${resources.name})`.as("owner_name");

const refColumns = {
  id: sources.id,
  companyId: sources.companyId,
  ownerType: sources.ownerType,
  ownerName,
  url: sources.url,
  adapter: sources.adapter,
  adapterConfig: sources.adapterConfig,
  enabled: sources.enabled,
  status: sources.status,
  lastJobCount: sources.lastJobCount,
  consecutiveFailures: sources.consecutiveFailures,
  interest: companies.interest,
};

type RefRow = {
  id: string;
  companyId: string | null;
  ownerType: "company" | "resource";
  ownerName: string;
  url: string | null;
  adapter: AdapterType | null;
  adapterConfig: unknown;
  enabled: boolean;
  status: SourceStatus;
  lastJobCount: number | null;
  consecutiveFailures: number;
  interest: string | null;
};

/** SourceRef (core) plus the owning company, for jobs.company_id. */
export type SourceRow = SourceRef & { companyId: string | null };

const toRef = (r: RefRow): SourceRow => ({ ...r, lastJobCount: r.lastJobCount ?? undefined });

function selectRefs(db: DbOrTx, where: SQL | undefined) {
  return db
    .select(refColumns)
    .from(sources)
    .leftJoin(companies, eq(sources.companyId, companies.id))
    .leftJoin(resources, eq(sources.resourceId, resources.id))
    .where(where)
    .orderBy(asc(sources.id));
}

const notArchived = sql`coalesce(${companies.archived}, false) = false and coalesce(${resources.archived}, false) = false`;

export interface RunnableFilter {
  sourceIds?: readonly string[];
  includeBroken?: boolean;
  /** profile.skipInterestLevels */
  skipInterestLevels?: readonly string[];
}

/** docs/pipeline.md step 2. */
export async function listRunnableSources(db: DbOrTx, f: RunnableFilter = {}): Promise<SourceRow[]> {
  const statuses: SourceStatus[] = f.includeBroken ? ["ok", "suspect", "broken"] : ["ok", "suspect"];
  const skip = f.skipInterestLevels ?? [];
  const rows = await selectRefs(
    db,
    and(
      eq(sources.enabled, true),
      isNotNull(sources.adapter),
      inArray(sources.status, statuses),
      notArchived,
      skip.length ? sql`(${companies.interest} is null or ${companies.interest} not in ${skip})` : undefined,
      f.sourceIds?.length ? inArray(sources.id, [...f.sourceIds]) : undefined,
    ),
  );
  return rows.map(toRef);
}

/**
 * Enabled, unconfigured sources with a URL (detection candidates).
 * `notTriedSince`: skip sources whose last detection attempt (`last_run_at`) is newer than this.
 */
export async function listUnconfiguredSources(
  db: DbOrTx,
  sourceIds?: readonly string[],
  opts: { notTriedSince?: Date } = {},
): Promise<SourceRow[]> {
  const rows = await selectRefs(
    db,
    and(
      eq(sources.enabled, true),
      eq(sources.status, "unconfigured"),
      isNotNull(sources.url),
      notArchived,
      sourceIds?.length ? inArray(sources.id, [...sourceIds]) : undefined,
      opts.notTriedSince ? sql`(${sources.lastRunAt} is null or ${sources.lastRunAt} < ${opts.notTriedSince.toISOString()}::timestamptz)` : undefined,
    ),
  );
  return rows.map(toRef);
}

/** Enabled, non-archived sources per status (the digest's Monday counts). Missing statuses → 0. */
export async function countSourcesByStatus<S extends SourceStatus>(db: DbOrTx, statuses: readonly S[]): Promise<Record<S, number>> {
  const out = Object.fromEntries(statuses.map((s) => [s, 0])) as Record<S, number>;
  if (!statuses.length) return out;
  const rows = await db
    .select({ status: sources.status, n: sql<number>`count(*)::int` })
    .from(sources)
    .leftJoin(companies, eq(sources.companyId, companies.id))
    .leftJoin(resources, eq(sources.resourceId, resources.id))
    .where(and(eq(sources.enabled, true), inArray(sources.status, [...statuses]), notArchived))
    .groupBy(sources.status);
  for (const r of rows) out[r.status as S] = r.n;
  return out;
}

/** Remember a failed detection attempt so daily scans don't retry it every run. */
export async function recordDetectionAttempt(db: DbOrTx, id: string, note: string, now: Date): Promise<void> {
  await db.update(sources).set({ lastRunAt: now, lastError: note.slice(0, 500) }).where(eq(sources.id, id));
}

export async function getSourceRef(db: DbOrTx, id: string): Promise<SourceRow | null> {
  const [row] = await selectRefs(db, eq(sources.id, id));
  return row ? toRef(row) : null;
}

export async function listAllSourceRefs(db: DbOrTx): Promise<SourceRow[]> {
  return (await selectRefs(db, undefined)).map(toRef);
}

export interface OwnerSourceInput {
  ownerType: "company" | "resource";
  ownerId: string;
  ownerName: string;
  url: string | null;
  /** Status for a new or re-pointed source (`manual` when there's nothing to scan). */
  status: Extract<SourceStatus, "unconfigured" | "manual">;
  notes?: string | null;
}

/**
 * Ensure the owner's main source exists and points at `url`.
 * A changed URL clears the adapter config and resets the status (docs/data-model.md → sources).
 */
export async function ensureOwnerSource(db: DbOrTx, input: OwnerSourceInput): Promise<{ id: string; outcome: UpsertOutcome }> {
  const ownerCol = input.ownerType === "company" ? sources.companyId : sources.resourceId;
  const [existing] = await db.select().from(sources).where(eq(ownerCol, input.ownerId)).orderBy(asc(sources.createdAt)).limit(1);

  if (existing) {
    if (existing.url === input.url) return { id: existing.id, outcome: "unchanged" };
    await db
      .update(sources)
      .set({ url: input.url, adapter: null, adapterConfig: null, configOrigin: null, status: input.status, consecutiveFailures: 0, lastError: null })
      .where(eq(sources.id, existing.id));
    return { id: existing.id, outcome: "updated" };
  }

  const base = slugify(input.ownerName);
  const taken = new Set(
    (await db.select({ id: sources.id }).from(sources).where(sql`${sources.id} = ${base} or ${sources.id} like ${`${base}-%`}`)).map((r) => r.id),
  );
  const id = uniqueSlug(base, taken);
  await db.insert(sources).values({
    id,
    ownerType: input.ownerType,
    companyId: input.ownerType === "company" ? input.ownerId : null,
    resourceId: input.ownerType === "resource" ? input.ownerId : null,
    url: input.url,
    status: input.status,
    notes: input.notes ?? null,
  });
  return { id, outcome: "inserted" };
}

/** Save a validated adapter config; the source becomes `ok`. */
export async function saveSourceConfig(
  db: DbOrTx,
  id: string,
  adapter: AdapterType,
  config: unknown,
  origin: ConfigOrigin,
  notes?: string,
): Promise<void> {
  await db
    .update(sources)
    .set({
      adapter,
      adapterConfig: config,
      configOrigin: origin,
      status: "ok",
      consecutiveFailures: 0,
      lastError: null,
      ...(notes !== undefined ? { notes: notes.slice(0, 500) } : {}),
    })
    .where(eq(sources.id, id));
}

export interface SourceHealthUpdate {
  id: string;
  status: SourceStatus;
  consecutiveFailures: number;
  lastError: string | null;
  ok: boolean;
  /** Raw job count; stored only when ok. */
  jobCount: number;
}

export async function updateSourceHealth(db: DbOrTx, u: SourceHealthUpdate, now: Date): Promise<void> {
  await db
    .update(sources)
    .set({
      status: u.status,
      consecutiveFailures: u.consecutiveFailures,
      lastError: u.lastError,
      lastRunAt: now,
      ...(u.ok ? { lastOkAt: now, lastJobCount: u.jobCount } : {}),
    })
    .where(eq(sources.id, u.id));
}

export interface SourcePatch {
  enabled?: boolean;
  /** `manual` = nothing to scan automatically (with a reason in notes); `unconfigured` undoes it. */
  status?: Extract<SourceStatus, "manual" | "unconfigured">;
  notes?: string | null;
}

/** Enable/disable, mark manual, notes (Sources page). Returns false when the source doesn't exist. */
export async function updateSource(db: DbOrTx, id: string, patch: SourcePatch): Promise<boolean> {
  const set = {
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch.status !== undefined ? { status: patch.status, consecutiveFailures: 0, lastError: null } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes?.slice(0, 500) ?? null } : {}),
  };
  if (Object.keys(set).length === 0) {
    const [row] = await db.select({ id: sources.id }).from(sources).where(eq(sources.id, id));
    return !!row;
  }
  const rows = await db.update(sources).set(set).where(eq(sources.id, id)).returning({ id: sources.id });
  return rows.length > 0;
}
