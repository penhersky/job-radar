// Typed fetch client for the UI. All UI data access goes through these /api routes.
import type { z } from "zod";
import type { ApiResponse, ApplicationsQuery, CompaniesQuery, JobsQuery, RunsQuery, SourcesQuery } from "./contracts";
import { currentPasskey, notifyPasskeyRejected } from "./passkey";
import { PASSKEY_HEADER } from "./passkey-header";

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

async function get<T>(path: string, query?: QueryInput, init?: RequestInit, passkey = currentPasskey()): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (passkey) headers[PASSKEY_HEADER] = passkey;
  const res = await fetch(`${path}${toSearch(query)}`, { cache: "no-store", ...init, headers: { ...headers, ...init?.headers } });
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const message = (body as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`;
    if (res.status === 401) notifyPasskeyRejected();
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

/** Ask the server whether `passkey` is accepted (no side effects; doesn't fire the rejected event). */
export async function checkPasskey(passkey: string | null): Promise<"ok" | "rejected" | "error"> {
  try {
    const res = await fetch("/api/auth/check", {
      cache: "no-store",
      headers: { Accept: "application/json", ...(passkey ? { [PASSKEY_HEADER]: passkey } : {}) },
    });
    if (res.ok) return "ok";
    return res.status === 401 ? "rejected" : "error";
  } catch {
    return "error";
  }
}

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
