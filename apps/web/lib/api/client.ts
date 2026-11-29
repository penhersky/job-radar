// Typed fetch client for the UI. All UI data access goes through these /api routes.
import type { z } from "zod";
import type {
  ApiResponse,
  ApplicationPatch,
  ApplicationsQuery,
  BulkTriageBody,
  CompaniesQuery,
  CompanyPatchBody,
  CreateCompanyBody,
  JobPatchBody,
  JobsQuery,
  ManualApplication,
  RunsQuery,
  SourcePatchBody,
  SourcesQuery,
  StartTaskBody,
  TasksQuery,
} from "./contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type QueryInput = Record<string, string | number | boolean | readonly (string | number)[] | undefined>;

export function toSearch(query: QueryInput = {}): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === "") continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Fired on any 401 (session expired or revoked); the app providers send the user to /login. */
export const UNAUTHORIZED_EVENT = "job-radar:unauthorized";

function onUnauthorized() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
}

async function request<T>(method: string, path: string, query?: QueryInput, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${path}${toSearch(query)}`, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const message = (data as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`;
    if (res.status === 401) onUnauthorized();
    throw new ApiError(res.status, message, data);
  }
  return data as T;
}

const get = <T>(path: string, query?: QueryInput) => request<T>("GET", path, query);
const send = <T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, query?: QueryInput) =>
  request<T>(method, path, query, body);
type In<S extends z.ZodType> = z.input<S>;

const id = (v: string) => encodeURIComponent(v);

export const api = {
  companies: {
    list: (q?: z.output<typeof CompaniesQuery>) => get<ApiResponse<"GET /api/companies">>("/api/companies", q),
    get: (companyId: string) => get<ApiResponse<"GET /api/companies/:id">>(`/api/companies/${id(companyId)}`),
    create: (body: In<typeof CreateCompanyBody>) => send<ApiResponse<"POST /api/companies">>("POST", "/api/companies", body),
    update: (companyId: string, body: In<typeof CompanyPatchBody>) =>
      send<ApiResponse<"PATCH /api/companies/:id">>("PATCH", `/api/companies/${id(companyId)}`, body),
  },
  sources: {
    list: (q?: z.output<typeof SourcesQuery>) => get<ApiResponse<"GET /api/sources">>("/api/sources", q),
    get: (sourceId: string) => get<ApiResponse<"GET /api/sources/:id">>(`/api/sources/${id(sourceId)}`),
    update: (sourceId: string, body: In<typeof SourcePatchBody>) =>
      send<ApiResponse<"PATCH /api/sources/:id">>("PATCH", `/api/sources/${id(sourceId)}`, body),
    detect: (sourceId: string, mode: "validate" | "save" = "validate") =>
      send<ApiResponse<"POST /api/sources/:id/detect">>("POST", `/api/sources/${id(sourceId)}/detect`, undefined, { mode }),
    test: (sourceId: string) => send<ApiResponse<"POST /api/sources/:id/test">>("POST", `/api/sources/${id(sourceId)}/test`),
    config: (sourceId: string, envelope: unknown, mode: "validate" | "save") =>
      send<ApiResponse<"POST /api/sources/:id/config">>("POST", `/api/sources/${id(sourceId)}/config`, envelope, { mode }),
  },
  jobs: {
    list: (q?: z.output<typeof JobsQuery>) => get<ApiResponse<"GET /api/jobs">>("/api/jobs", q),
    get: (jobId: string) => get<ApiResponse<"GET /api/jobs/:id">>(`/api/jobs/${id(jobId)}`),
    update: (jobId: string, body: In<typeof JobPatchBody>) => send<ApiResponse<"PATCH /api/jobs/:id">>("PATCH", `/api/jobs/${id(jobId)}`, body),
    bulkTriage: (body: In<typeof BulkTriageBody>) => send<ApiResponse<"POST /api/jobs/triage">>("POST", "/api/jobs/triage", body),
  },
  runs: {
    list: (q?: z.output<typeof RunsQuery>) => get<ApiResponse<"GET /api/runs">>("/api/runs", q),
    get: (runId: string) => get<ApiResponse<"GET /api/runs/:id">>(`/api/runs/${id(runId)}`),
  },
  applications: {
    list: (q?: z.output<typeof ApplicationsQuery>) => get<ApiResponse<"GET /api/applications">>("/api/applications", q),
    get: (applicationId: string) => get<ApiResponse<"GET /api/applications/:id">>(`/api/applications/${id(applicationId)}`),
    createFromJob: (jobId: string) => send<ApiResponse<"POST /api/applications">>("POST", "/api/applications", { jobId }),
    create: (body: ManualApplication) => send<ApiResponse<"POST /api/applications">>("POST", "/api/applications", body),
    update: (applicationId: string, body: ApplicationPatch) =>
      send<ApiResponse<"PATCH /api/applications/:id">>("PATCH", `/api/applications/${id(applicationId)}`, body),
    undoFromJob: (applicationId: string) =>
      send<ApiResponse<"DELETE /api/applications/:id">>("DELETE", `/api/applications/${id(applicationId)}`),
  },
  tasks: {
    list: (q?: z.output<typeof TasksQuery>) => get<ApiResponse<"GET /api/tasks">>("/api/tasks", q),
    get: (taskId: string) => get<ApiResponse<"GET /api/tasks/:id">>(`/api/tasks/${id(taskId)}`),
    start: (body: In<typeof StartTaskBody>) => send<ApiResponse<"POST /api/tasks">>("POST", "/api/tasks", body),
  },
  settings: {
    get: () => get<ApiResponse<"GET /api/settings">>("/api/settings"),
    put: (key: "profile" | "candidate", value: unknown) => send<ApiResponse<"PUT /api/settings/:key">>("PUT", `/api/settings/${key}`, value),
    telegramTest: () => send<ApiResponse<"POST /api/settings/telegram-test">>("POST", "/api/settings/telegram-test"),
  },
};
