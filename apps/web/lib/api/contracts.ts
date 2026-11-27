// API contract: query schemas (validated by the route handlers, used by the client to build URLs)
// and response types. Browser-safe: zod + type-only imports.
import { z } from "zod";
import type {
  ApplicationListItem,
  CompanyDetail,
  CompanyOverview,
  JobDetail,
  JobListItem,
  RunDetail,
  RunListItem,
  SourceDetail,
  SourceOverview,
} from "@job-radar/db";

const list = <T extends z.ZodType>(item: T) => z.union([item, z.array(item)]).transform((v) => (Array.isArray(v) ? v : [v]));
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export const SOURCE_STATUSES = ["unconfigured", "ok", "suspect", "broken", "manual", "disabled"] as const;
export const TRIAGES = ["new", "apply", "later", "skip"] as const;
export const APP_STATUSES = ["draft", "applied", "screening", "tech_interview", "test_task", "final", "offer", "rejected", "withdrawn", "skipped"] as const;

export const CompaniesQuery = z
  .object({ includeArchived: bool.optional(), q: z.string().max(100).optional() })
  .strict();

export const SourcesQuery = z
  .object({
    status: list(z.enum(SOURCE_STATUSES)).optional(),
    ownerType: z.enum(["company", "resource"]).optional(),
    companyId: z.uuid().optional(),
  })
  .strict();

export const JobsQuery = z
  .object({
    state: z.enum(["open", "closed", "all"]).optional(),
    triage: list(z.enum(TRIAGES)).optional(),
    filter: z.enum(["pass", "review"]).optional(),
    sourceId: z.string().max(80).optional(),
    companyId: z.uuid().optional(),
    q: z.string().max(100).optional(),
    minScore: int(0, 100).optional(),
    applied: bool.optional(),
    sort: z.enum(["firstSeen", "lastSeen", "score", "company"]).optional(),
    page: int(1, 10_000).optional(),
    pageSize: int(1, 200).optional(),
  })
  .strict();

export const RunsQuery = z.object({ limit: int(1, 200).optional() }).strict();

export const ApplicationsQuery = z
  .object({
    status: list(z.enum(APP_STATUSES)).optional(),
    needFollowUp: bool.optional(),
    companyId: z.uuid().optional(),
  })
  .strict();

/** What JSON does to a value: Dates become ISO strings. */
export type Jsonify<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Jsonify<U>[]
    : T extends object
      ? { [K in keyof T]: Jsonify<T[K]> }
      : T;

export interface ApiResponses {
  "GET /api/companies": { items: CompanyOverview[] };
  "GET /api/companies/:id": CompanyDetail;
  "GET /api/sources": { items: SourceOverview[] };
  "GET /api/sources/:id": SourceDetail;
  "GET /api/jobs": { items: JobListItem[]; total: number; page: number; pageSize: number };
  "GET /api/jobs/:id": JobDetail;
  "GET /api/runs": { items: RunListItem[] };
  "GET /api/runs/:id": RunDetail;
  "GET /api/applications": { items: ApplicationListItem[] };
  "GET /api/settings": { profile: unknown; candidate: unknown; updatedAt: Record<string, Date> };
}

export type ApiResponse<K extends keyof ApiResponses> = Jsonify<ApiResponses[K]>;
