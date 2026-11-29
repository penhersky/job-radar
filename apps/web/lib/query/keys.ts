// TanStack Query keys: [route, query]. Mutations invalidate by prefix (e.g. ["jobs"]).
export const qk = {
  jobs: (q?: object) => ["jobs", q ?? {}] as const,
  job: (id: string) => ["jobs", "detail", id] as const,
  companies: (q?: object) => ["companies", q ?? {}] as const,
  company: (id: string) => ["companies", "detail", id] as const,
  sources: (q?: object) => ["sources", q ?? {}] as const,
  source: (id: string) => ["sources", "detail", id] as const,
  runs: (q?: object) => ["runs", q ?? {}] as const,
  run: (id: string) => ["runs", "detail", id] as const,
  tasks: (q?: object) => ["tasks", q ?? {}] as const,
  task: (id: string) => ["tasks", "detail", id] as const,
  applications: (q?: object) => ["applications", q ?? {}] as const,
  application: (id: string) => ["applications", "detail", id] as const,
  settings: () => ["settings"] as const,
};
