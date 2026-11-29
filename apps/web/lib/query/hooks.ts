"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api/client";
import type { ApiResponse, ApplicationPatch } from "@/lib/api/contracts";
import { qk } from "./keys";

type Q<F extends (...args: never[]) => unknown> = Parameters<F>[0];

export const useJobs = (q: Q<typeof api.jobs.list>) => useQuery({ queryKey: qk.jobs(q), queryFn: () => api.jobs.list(q) });
export const useJob = (id: string | null) =>
  useQuery({ queryKey: qk.job(id ?? ""), queryFn: () => api.jobs.get(id!), enabled: !!id });
export const useCompanies = (q: Q<typeof api.companies.list>) =>
  useQuery({ queryKey: qk.companies(q), queryFn: () => api.companies.list(q) });
export const useCompany = (id: string) => useQuery({ queryKey: qk.company(id), queryFn: () => api.companies.get(id) });
export const useSources = (q: Q<typeof api.sources.list>) => useQuery({ queryKey: qk.sources(q), queryFn: () => api.sources.list(q) });
export const useSource = (id: string) => useQuery({ queryKey: qk.source(id), queryFn: () => api.sources.get(id) });
export const useRuns = (q: Q<typeof api.runs.list>) => useQuery({ queryKey: qk.runs(q), queryFn: () => api.runs.list(q) });
export const useRun = (id: string) => useQuery({ queryKey: qk.run(id), queryFn: () => api.runs.get(id) });
export const useSettings = () => useQuery({ queryKey: qk.settings(), queryFn: api.settings.get });
export const useApplications = (q: Q<typeof api.applications.list>) =>
  useQuery({ queryKey: qk.applications(q), queryFn: () => api.applications.list(q) });
export const useApplication = (id: string | null) =>
  useQuery({ queryKey: qk.application(id ?? ""), queryFn: () => api.applications.get(id!), enabled: !!id });

/** A worker task, polled every 3 s while it's queued or running. */
export function useTask(id: string | null) {
  return useQuery({
    queryKey: qk.task(id ?? ""),
    queryFn: () => api.tasks.get(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === "queued" || s === "running" || s === undefined ? 3000 : false;
    },
  });
}

/** The active scan task, if any (top bar). */
export const useActiveScan = () =>
  useQuery({
    queryKey: qk.tasks({ type: "scan" }),
    queryFn: () => api.tasks.list({ type: "scan" }),
    refetchInterval: 15_000,
    select: (d) => d.items[0] ?? null,
  });

const errorToast = (prefix: string) => (e: unknown) => toast.error(`${prefix}: ${e instanceof Error ? e.message : "failed"}`);

export function useStartTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.tasks.start,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      if (r.task.status === "failed") toast.error(r.task.error ?? "Couldn't start the worker");
      else if (!r.created) toast.info("Already running; showing the current task");
    },
    onError: errorToast("Couldn't start the task"),
  });
}

export function useUpdateCompany(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.companies.update>[1]) => api.companies.update(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["sources"] });
    },
    onError: errorToast("Couldn't save"),
  });
}

export function useUpdateSource(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.sources.update>[1]) => api.sources.update(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sources"] });
      void qc.invalidateQueries({ queryKey: ["companies"] });
    },
    onError: errorToast("Couldn't update the source"),
  });
}

export function useUpdateJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & Parameters<typeof api.jobs.update>[1]) => api.jobs.update(id, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["jobs"] }),
    onError: errorToast("Couldn't update the job"),
  });
}

/** Applications change company counts, job `applied` flags and the follow-up badge. */
function invalidateApplications(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["applications"] });
  void qc.invalidateQueries({ queryKey: ["companies"] });
  void qc.invalidateQueries({ queryKey: ["jobs"] });
}

export function useCreateApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.applications.create,
    onSuccess: () => invalidateApplications(qc),
    onError: errorToast("Couldn't add the application"),
  });
}

type AppRow = ApiResponse<"GET /api/applications/:id">;
type AppCache = { items: AppRow[] } | AppRow | undefined;

/**
 * Edit an application. Optimistic: every cached list and the detail entry are patched first
 * (a board move shows at once) and rolled back if the server says no.
 */
export function useUpdateApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ApplicationPatch }) => api.applications.update(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["applications"] });
      const snapshot = qc.getQueriesData<AppCache>({ queryKey: ["applications"] });
      const merge = (row: AppRow): AppRow => (row.id === id ? ({ ...row, ...patch } as AppRow) : row);
      qc.setQueriesData<AppCache>({ queryKey: ["applications"] }, (data) => {
        if (!data) return data;
        return "items" in data ? { ...data, items: data.items.map(merge) } : merge(data);
      });
      return { snapshot };
    },
    onError: (e, _vars, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
      errorToast("Couldn't save the application")(e);
    },
    onSettled: () => invalidateApplications(qc),
  });
}

/** Save `profile` or `candidate`. Validation errors come back as an ApiError with `body.issues`. */
export function useSaveSetting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: "profile" | "candidate"; value: unknown }) => api.settings.put(key, value),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.settings() }),
  });
}
