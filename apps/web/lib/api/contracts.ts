// API contract: query schemas (validated by the route handlers, used by the client to build URLs)
// and response types. Browser-safe: zod + type-only imports.
import { z } from "zod";
import type {
  ApplicationListItem,
  ApplicationRow,
  CompanyDetail,
  CompanyOverview,
  JobDetail,
  JobListItem,
  RunDetail,
  RunListItem,
  SourceDetail,
  SourceOverview,
  WorkerTask,
} from "@job-radar/db";
import type { Proposal } from "@job-radar/adapters";
import type { Candidate, Profile } from "@job-radar/config";

const list = <T extends z.ZodType>(item: T) => z.union([item, z.array(item)]).transform((v) => (Array.isArray(v) ? v : [v]));
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export const SOURCE_STATUSES = ["unconfigured", "ok", "suspect", "broken", "manual", "disabled"] as const;
export const TRIAGES = ["new", "apply", "later", "skip"] as const;
export const WORKPLACES = ["remote", "hybrid", "onsite", "unknown"] as const;
export const TASK_TYPES = ["scan", "detect", "test_source"] as const;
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
    companyQ: z.string().max(100).optional(),
    workplace: list(z.enum(WORKPLACES)).optional(),
    interest: list(z.string().max(60)).optional(),
    minScore: int(0, 100).optional(),
    applied: bool.optional(),
    sort: z.enum(["firstSeen", "lastSeen", "score", "company"]).optional(),
    page: int(1, 10_000).optional(),
    pageSize: int(1, 200).optional(),
  })
  .strict();

/** CSV export of jobs: the /jobs filters without paging; `state` defaults to all. */
export const JobsExportQuery = JobsQuery.omit({ page: true, pageSize: true });

export const RunsQuery = z.object({ limit: int(1, 200).optional() }).strict();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a YYYY-MM-DD date");

export const ApplicationsQuery = z
  .object({
    status: list(z.enum(APP_STATUSES)).optional(),
    needFollowUp: bool.optional(),
    companyId: z.uuid().optional(),
    appliedFrom: isoDate.optional(),
    appliedTo: isoDate.optional(),
    q: z.string().max(100).optional(),
  })
  .strict();

export const TasksQuery = z
  .object({ active: bool.optional(), type: z.enum(TASK_TYPES).optional() })
  .strict();

// ---------- write bodies ----------

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).nullable().optional().transform((v) => (v === "" ? null : v));
const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^https?:\/\//i.test(v) && URL.canParse(v), "must be an http(s) URL");
const optUrl = z.union([httpUrl, z.literal(""), z.null()]).optional().transform((v) => (v === "" ? null : v));

export const JobPatchBody = z
  .object({ triage: z.enum(TRIAGES).optional(), notes: optText(5000) })
  .strict()
  .refine((b) => b.triage !== undefined || b.notes !== undefined, "nothing to change");

export const BulkTriageBody = z.object({ ids: z.array(z.uuid()).min(1).max(200), triage: z.enum(TRIAGES) }).strict();

const optDate = z.union([isoDate, z.literal(""), z.null()]).optional().transform((v) => (v === "" ? null : v));

/** Editable application fields (`extra` stays read-only). */
const applicationFields = {
  appliedOn: isoDate,
  companyId: z.uuid().nullable(),
  companyName: text(120).min(1),
  position: text(300).min(1),
  jobLink: optUrl,
  status: z.enum(APP_STATUSES),
  verdict: optText(200),
  resource: optText(200),
  needFollowUp: z.boolean(),
  targetSalary: optText(200),
  contactPerson: optText(500),
  hasTestTask: z.boolean(),
  startDate: optDate,
  prescreeningDate: optDate,
  hrCallDate: optDate,
  techInterviewDate: optDate,
  notes: optText(20_000),
};

/** "Add application" for a job found elsewhere (LinkedIn, e-mail, boards). */
export const ManualApplicationBody = z
  .object({
    ...applicationFields,
    companyId: applicationFields.companyId.optional(),
    status: applicationFields.status.default("applied"),
    needFollowUp: applicationFields.needFollowUp.optional(),
    hasTestTask: applicationFields.hasTestTask.optional(),
  })
  .strict();

/** `{ jobId }` (Inbox → Apply) or a manual application. */
export const CreateApplicationBody = z.union([z.object({ jobId: z.uuid() }).strict(), ManualApplicationBody]);

export const ApplicationPatchBody = z
  .object(applicationFields)
  .partial()
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), "nothing to change");
export type ApplicationPatch = z.input<typeof ApplicationPatchBody>;
export type ManualApplication = z.input<typeof ManualApplicationBody>;

const companyFields = {
  careerUrl: optUrl,
  linkedinUrl: optUrl,
  size: optText(60),
  interest: optText(60),
  recruiterContact: optText(500),
  techContact: optText(500),
  personalLetter: optText(20_000),
  notes: optText(5000),
};

export const CreateCompanyBody = z.object({ name: text(120).min(1), ...companyFields }).strict();

export const CompanyPatchBody = z
  .object({ name: text(120).min(1).optional(), archived: z.boolean().optional(), ...companyFields })
  .strict();

export const SourcePatchBody = z
  .object({
    enabled: z.boolean().optional(),
    status: z.enum(["manual", "unconfigured"]).optional(),
    notes: optText(500),
  })
  .strict();

export const ModeQuery = z.object({ mode: z.enum(["validate", "save"]).default("validate") }).strict();

export const StartTaskBody = z.discriminatedUnion("type", [
  z.object({ type: z.literal("scan"), payload: z.object({ sourceIds: z.array(z.string().max(80)).max(50).optional() }).strict().default({}) }),
  z.object({ type: z.literal("detect"), payload: z.object({ sourceId: z.string().min(1).max(80) }).strict() }),
  z.object({
    type: z.literal("test_source"),
    payload: z
      .object({
        sourceId: z.string().min(1).max(80),
        adapter: z.string().max(40).optional(),
        config: z.unknown().optional(),
        notes: z.string().max(500).optional(),
        saveOnPass: z.boolean().optional(),
      })
      .strict(),
  }),
]);

// ---------- inline operation results ----------

export interface DetectResponse {
  detection: { adapter: string; config: unknown } | null;
  verified: boolean;
  jobCount: number;
  note: string;
  saved: boolean;
  timedOut?: boolean;
}

/** A config proposal (proposeConfig), or the inline budget ran out. */
export type ProposalResponse = (Proposal & { timedOut?: false }) | { timedOut: true };
export type TestSourceResponse = ProposalResponse;
/** POST /api/sources/:id/config: the proposal, whether it was saved, or the worker task testing it. */
export type ConfigImportResponse = ProposalResponse & { saved?: boolean; taskId?: string };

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
  "GET /api/applications/:id": ApplicationRow;
  "GET /api/settings": { profile: Profile | null; candidate: Candidate | null; updatedAt: Record<string, Date> };
  "PUT /api/settings/:key": { ok: true; updatedAt: Date };
  "POST /api/settings/telegram-test": { ok: true };
  "PATCH /api/jobs/:id": { ok: true };
  "POST /api/jobs/triage": { updated: number };
  "POST /api/applications": { id: string };
  "PATCH /api/applications/:id": { ok: true };
  "DELETE /api/applications/:id": { jobId: string };
  "POST /api/companies": { id: string; sourceId: string };
  "PATCH /api/companies/:id": { ok: true };
  "PATCH /api/sources/:id": { ok: true };
  "POST /api/sources/:id/detect": DetectResponse;
  "POST /api/sources/:id/test": TestSourceResponse;
  "POST /api/sources/:id/config": ConfigImportResponse;
  "POST /api/tasks": { task: WorkerTask; created: boolean };
  "GET /api/tasks": { items: WorkerTask[] };
  "GET /api/tasks/:id": WorkerTask;
}

export type ApiResponse<K extends keyof ApiResponses> = Jsonify<ApiResponses[K]>;
