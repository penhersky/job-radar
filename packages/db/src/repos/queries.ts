// Read models for the web API (apps/web/app/api/**). Plain JSON-friendly shapes; dates are Date objects.
import { and, asc, count, desc, eq, getTableColumns, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { applications, companies, jobs, resources, runs, runSourceResults, settings, sources } from "../schema/index";
import type { DbOrTx } from "../types";

const ownerName = sql<string>`coalesce(${companies.name}, ${resources.name})`;

// ---------- companies ----------

export interface SourceChip {
  id: string;
  status: string;
  adapter: string | null;
}

export async function listCompaniesOverview(db: DbOrTx, opts: { includeArchived?: boolean; q?: string } = {}) {
  // Correlated subqueries must name the outer table explicitly: in a single-table select Drizzle
  // renders ${companies.id} as a bare "id", which would bind to the inner table.
  const outerId = sql.raw(`"companies"."id"`);
  const openJobs = sql<number>`(select count(*)::int from ${jobs} j where j.company_id = ${outerId} and j.state = 'open')`;
  const applicationCount = sql<number>`(select count(*)::int from ${applications} a where a.company_id = ${outerId})`;
  const sourceChips = sql<SourceChip[]>`coalesce((
    select json_agg(json_build_object('id', s.id, 'status', s.status, 'adapter', s.adapter) order by s.id)
    from ${sources} s where s.company_id = ${outerId}), '[]'::json)`;
  return db
    .select({
      id: companies.id,
      name: companies.name,
      size: companies.size,
      interest: companies.interest,
      careerUrl: companies.careerUrl,
      linkedinUrl: companies.linkedinUrl,
      archived: companies.archived,
      openJobs,
      applications: applicationCount,
      sources: sourceChips,
    })
    .from(companies)
    .where(
      and(
        opts.includeArchived ? undefined : eq(companies.archived, false),
        opts.q ? ilike(companies.name, `%${escapeLike(opts.q)}%`) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${companies.name})`));
}
export type CompanyOverview = Awaited<ReturnType<typeof listCompaniesOverview>>[number];

export async function getCompanyDetail(db: DbOrTx, id: string) {
  const [company] = await db.select().from(companies).where(eq(companies.id, id));
  if (!company) return null;
  const [companySources, companyApplications, [jobCounts]] = await Promise.all([
    listSourcesOverview(db, { companyId: id }),
    db.select().from(applications).where(eq(applications.companyId, id)).orderBy(desc(applications.appliedOn)),
    db
      .select({
        open: sql<number>`count(*) filter (where ${jobs.state} = 'open')::int`,
        closed: sql<number>`count(*) filter (where ${jobs.state} = 'closed')::int`,
      })
      .from(jobs)
      .where(eq(jobs.companyId, id)),
  ]);
  return { company, sources: companySources, applications: companyApplications, jobs: jobCounts ?? { open: 0, closed: 0 } };
}
export type CompanyDetail = NonNullable<Awaited<ReturnType<typeof getCompanyDetail>>>;

// ---------- sources ----------

const sourceOverviewColumns = {
  id: sources.id,
  ownerType: sources.ownerType,
  ownerName,
  companyId: sources.companyId,
  resourceId: sources.resourceId,
  url: sources.url,
  adapter: sources.adapter,
  configOrigin: sources.configOrigin,
  enabled: sources.enabled,
  status: sources.status,
  lastRunAt: sources.lastRunAt,
  lastOkAt: sources.lastOkAt,
  lastJobCount: sources.lastJobCount,
  consecutiveFailures: sources.consecutiveFailures,
  lastError: sources.lastError,
};

export interface SourceListQuery {
  status?: (typeof sources.status.enumValues)[number][];
  ownerType?: "company" | "resource";
  companyId?: string;
}

export async function listSourcesOverview(db: DbOrTx, q: SourceListQuery = {}) {
  return db
    .select(sourceOverviewColumns)
    .from(sources)
    .leftJoin(companies, eq(sources.companyId, companies.id))
    .leftJoin(resources, eq(sources.resourceId, resources.id))
    .where(
      and(
        q.status?.length ? inArray(sources.status, q.status) : undefined,
        q.ownerType ? eq(sources.ownerType, q.ownerType) : undefined,
        q.companyId ? eq(sources.companyId, q.companyId) : undefined,
      ),
    )
    .orderBy(asc(sources.id));
}
export type SourceOverview = Awaited<ReturnType<typeof listSourcesOverview>>[number];

/** Source + config + the last 30 per-run results (health history). */
export async function getSourceDetail(db: DbOrTx, id: string) {
  const [source] = await db
    .select({ ...sourceOverviewColumns, adapterConfig: sources.adapterConfig, notes: sources.notes })
    .from(sources)
    .leftJoin(companies, eq(sources.companyId, companies.id))
    .leftJoin(resources, eq(sources.resourceId, resources.id))
    .where(eq(sources.id, id));
  if (!source) return null;
  const history = await db
    .select({
      runId: runSourceResults.runId,
      startedAt: runs.startedAt,
      ok: runSourceResults.ok,
      jobCount: runSourceResults.jobCount,
      newCount: runSourceResults.newCount,
      durationMs: runSourceResults.durationMs,
      error: runSourceResults.error,
    })
    .from(runSourceResults)
    .innerJoin(runs, eq(runSourceResults.runId, runs.id))
    .where(eq(runSourceResults.sourceId, id))
    .orderBy(desc(runs.startedAt))
    .limit(30);
  return { source, history };
}
export type SourceDetail = NonNullable<Awaited<ReturnType<typeof getSourceDetail>>>;

// ---------- jobs ----------

export const JOB_SORTS = ["firstSeen", "lastSeen", "score", "company"] as const;

export interface JobListQuery {
  state?: "open" | "closed" | "all";
  triage?: (typeof jobs.triage.enumValues)[number][];
  filter?: "pass" | "review";
  sourceId?: string;
  companyId?: string;
  /** Case-insensitive title search. */
  q?: string;
  /** Case-insensitive company-name search (Inbox). */
  companyQ?: string;
  workplace?: (typeof jobs.workplace.enumValues)[number][];
  /** companies.interest values. */
  interest?: string[];
  minScore?: number;
  applied?: boolean;
  sort?: (typeof JOB_SORTS)[number];
  page?: number;
  pageSize?: number;
}

const jobListColumns = {
  id: jobs.id,
  sourceId: jobs.sourceId,
  companyId: jobs.companyId,
  companyName: jobs.companyName,
  title: jobs.title,
  location: jobs.location,
  workplace: jobs.workplace,
  department: jobs.department,
  salary: jobs.salary,
  employmentType: jobs.employmentType,
  notes: jobs.notes,
  url: jobs.url,
  postedAt: jobs.postedAt,
  firstSeenAt: jobs.firstSeenAt,
  lastSeenAt: jobs.lastSeenAt,
  state: jobs.state,
  closedAt: jobs.closedAt,
  filter: jobs.filter,
  filterReason: jobs.filterReason,
  score: jobs.score,
  triage: jobs.triage,
  applied: jobs.applied,
  interest: companies.interest,
  size: companies.size,
};

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function jobWhere(q: JobListQuery): SQL | undefined {
  return and(
    q.state && q.state !== "all" ? eq(jobs.state, q.state) : q.state === "all" ? undefined : eq(jobs.state, "open"),
    q.triage?.length ? inArray(jobs.triage, q.triage) : undefined,
    q.filter ? eq(jobs.filter, q.filter) : undefined,
    q.sourceId ? eq(jobs.sourceId, q.sourceId) : undefined,
    q.companyId ? eq(jobs.companyId, q.companyId) : undefined,
    q.q ? ilike(jobs.title, `%${escapeLike(q.q)}%`) : undefined,
    q.companyQ ? ilike(jobs.companyName, `%${escapeLike(q.companyQ)}%`) : undefined,
    q.workplace?.length ? inArray(jobs.workplace, q.workplace) : undefined,
    q.interest?.length ? inArray(companies.interest, q.interest) : undefined,
    q.minScore !== undefined ? gte(jobs.score, q.minScore) : undefined,
    q.applied !== undefined ? eq(jobs.applied, q.applied) : undefined,
  );
}

const JOB_ORDER: Record<(typeof JOB_SORTS)[number], SQL[]> = {
  firstSeen: [sql`${jobs.firstSeenAt} desc`, sql`${jobs.id}`],
  lastSeen: [sql`${jobs.lastSeenAt} desc`, sql`${jobs.id}`],
  score: [sql`${jobs.score} desc nulls last`, sql`${jobs.firstSeenAt} desc`],
  company: [sql`lower(${jobs.companyName})`, sql`${jobs.firstSeenAt} desc`],
};

/** Paginated job list (default: open jobs, newest first, 50 per page). */
export async function listJobs(db: DbOrTx, q: JobListQuery = {}) {
  const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 200);
  const page = Math.max(q.page ?? 1, 1);
  const where = jobWhere(q);
  const [items, [total]] = await Promise.all([
    db
      .select(jobListColumns)
      .from(jobs)
      .leftJoin(companies, eq(jobs.companyId, companies.id))
      .where(where)
      .orderBy(...JOB_ORDER[q.sort ?? "firstSeen"])
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(jobs).leftJoin(companies, eq(jobs.companyId, companies.id)).where(where),
  ]);
  return { items, total: total?.n ?? 0, page, pageSize };
}
export type JobListItem = Awaited<ReturnType<typeof listJobs>>["items"][number];

/** Every job matching the filters, unpaged (CSV export). Stored jobs are only matching ones, so this stays small. */
export async function listJobsForExport(db: DbOrTx, q: Omit<JobListQuery, "page" | "pageSize"> = {}) {
  return db
    .select(jobListColumns)
    .from(jobs)
    .leftJoin(companies, eq(jobs.companyId, companies.id))
    .where(jobWhere(q))
    .orderBy(...JOB_ORDER[q.sort ?? "firstSeen"]);
}

/** The full job, plus the id of the application linked to it (if any). */
export async function getJob(db: DbOrTx, id: string) {
  const [job] = await db
    .select({ ...getTableColumns(jobs), applicationId: applications.id })
    .from(jobs)
    .leftJoin(applications, eq(applications.jobId, jobs.id))
    .where(eq(jobs.id, id));
  return job ?? null;
}
export type JobDetail = NonNullable<Awaited<ReturnType<typeof getJob>>>;

// ---------- runs ----------

export async function listRuns(db: DbOrTx, opts: { limit?: number } = {}) {
  return db
    .select()
    .from(runs)
    .orderBy(desc(runs.startedAt))
    .limit(Math.min(Math.max(opts.limit ?? 50, 1), 200));
}
export type RunListItem = Awaited<ReturnType<typeof listRuns>>[number];

export async function getRunDetail(db: DbOrTx, id: string) {
  const [run] = await db.select().from(runs).where(eq(runs.id, id));
  if (!run) return null;
  const results = await db
    .select({
      sourceId: runSourceResults.sourceId,
      ownerName,
      adapter: sources.adapter,
      ok: runSourceResults.ok,
      jobCount: runSourceResults.jobCount,
      newCount: runSourceResults.newCount,
      durationMs: runSourceResults.durationMs,
      error: runSourceResults.error,
    })
    .from(runSourceResults)
    .innerJoin(sources, eq(runSourceResults.sourceId, sources.id))
    .leftJoin(companies, eq(sources.companyId, companies.id))
    .leftJoin(resources, eq(sources.resourceId, resources.id))
    .where(eq(runSourceResults.runId, id))
    .orderBy(asc(runSourceResults.ok), asc(runSourceResults.sourceId));
  return { run, results };
}
export type RunDetail = NonNullable<Awaited<ReturnType<typeof getRunDetail>>>;

// ---------- applications ----------

export interface ApplicationListQuery {
  status?: (typeof applications.status.enumValues)[number][];
  needFollowUp?: boolean;
  companyId?: string;
  jobId?: string;
  /** applied_on range, inclusive (`YYYY-MM-DD`). */
  appliedFrom?: string;
  appliedTo?: string;
  /** Case-insensitive search in company name and position. */
  q?: string;
}

export async function listApplications(db: DbOrTx, q: ApplicationListQuery = {}) {
  return db
    .select()
    .from(applications)
    .where(
      and(
        q.status?.length ? inArray(applications.status, q.status) : undefined,
        q.needFollowUp !== undefined ? eq(applications.needFollowUp, q.needFollowUp) : undefined,
        q.companyId ? eq(applications.companyId, q.companyId) : undefined,
        q.jobId ? eq(applications.jobId, q.jobId) : undefined,
        q.appliedFrom ? gte(applications.appliedOn, q.appliedFrom) : undefined,
        q.appliedTo ? lte(applications.appliedOn, q.appliedTo) : undefined,
        q.q
          ? or(ilike(applications.companyName, `%${escapeLike(q.q)}%`), ilike(applications.position, `%${escapeLike(q.q)}%`))
          : undefined,
      ),
    )
    .orderBy(desc(applications.appliedOn), asc(applications.companyName));
}
export type ApplicationListItem = Awaited<ReturnType<typeof listApplications>>[number];

// ---------- settings ----------

/** Raw settings values (validated by the caller). */
export async function getAllSettings(db: DbOrTx) {
  const rows = await db.select().from(settings);
  return Object.fromEntries(rows.map((r) => [r.key, { value: r.value, updatedAt: r.updatedAt }])) as Record<
    string,
    { value: unknown; updatedAt: Date }
  >;
}
