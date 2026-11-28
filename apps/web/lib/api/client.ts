// Typed fetch client for the UI. All UI data access goes through these /api routes.
import type { z } from "zod";
import type { ApiResponse, ApplicationsQuery, CompaniesQuery, JobsQuery, RunsQuery, SourcesQuery } from "./contracts";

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

const id = (v: string) => encodeURIComponent(v);

export const api = {
  companies: {
    list: (q?: z.output<typeof CompaniesQuery>) => get<ApiResponse<"GET /api/companies">>("/api/companies", q),
    get: (companyId: string) => get<ApiResponse<"GET /api/companies/:id">>(`/api/companies/${id(companyId)}`),
  },
  sources: {
    list: (q?: z.output<typeof SourcesQuery>) => get<ApiResponse<"GET /api/sources">>("/api/sources", q),
    get: (sourceId: string) => get<ApiResponse<"GET /api/sources/:id">>(`/api/sources/${id(sourceId)}`),
  },
  jobs: {
    list: (q?: z.output<typeof JobsQuery>) => get<ApiResponse<"GET /api/jobs">>("/api/jobs", q),
    get: (jobId: string) => get<ApiResponse<"GET /api/jobs/:id">>(`/api/jobs/${id(jobId)}`),
  },
  runs: {
    list: (q?: z.output<typeof RunsQuery>) => get<ApiResponse<"GET /api/runs">>("/api/runs", q),
    get: (runId: string) => get<ApiResponse<"GET /api/runs/:id">>(`/api/runs/${id(runId)}`),
  },
  applications: {
    list: (q?: z.output<typeof ApplicationsQuery>) => get<ApiResponse<"GET /api/applications">>("/api/applications", q),
  },
  settings: {
    get: () => get<ApiResponse<"GET /api/settings">>("/api/settings"),
  },
};
