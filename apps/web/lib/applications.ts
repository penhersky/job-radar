// Pure helpers for the Applications table and board (client-side sorting and grouping).
import type { ApiResponse } from "@/lib/api/contracts";
import { APP_STATUS_ORDER, type AppStatus } from "@/lib/app-status";

export type ApplicationItem = ApiResponse<"GET /api/applications">["items"][number];

export const APPLICATION_SORTS = ["appliedOn", "company", "position", "status", "verdict", "resource", "followUp", "hrCallDate", "techInterviewDate", "targetSalary"] as const;
export type ApplicationSort = (typeof APPLICATION_SORTS)[number];
export type SortDir = "asc" | "desc";

const SORT_VALUE: Record<ApplicationSort, (a: ApplicationItem) => string | number | null> = {
  appliedOn: (a) => a.appliedOn,
  company: (a) => a.companyName.toLowerCase(),
  position: (a) => a.position.toLowerCase(),
  status: (a) => APP_STATUS_ORDER.indexOf(a.status),
  verdict: (a) => a.verdict?.toLowerCase() ?? null,
  resource: (a) => a.resource?.toLowerCase() ?? null,
  followUp: (a) => (a.needFollowUp ? 0 : 1),
  hrCallDate: (a) => a.hrCallDate,
  techInterviewDate: (a) => a.techInterviewDate,
  targetSalary: (a) => a.targetSalary?.toLowerCase() ?? null,
};

/** Sort a copy; empty values always go last, ties newest first. */
export function sortApplications(items: readonly ApplicationItem[], sort: ApplicationSort, dir: SortDir): ApplicationItem[] {
  const value = SORT_VALUE[sort];
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === y) return b.appliedOn.localeCompare(a.appliedOn);
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : 1) * sign;
  });
}

/** Board columns: every status, newest first inside a column. */
export function groupByStatus(items: readonly ApplicationItem[]): Record<AppStatus, ApplicationItem[]> {
  const groups = Object.fromEntries(APP_STATUS_ORDER.map((s) => [s, [] as ApplicationItem[]])) as Record<AppStatus, ApplicationItem[]>;
  for (const a of items) groups[a.status].push(a);
  for (const s of APP_STATUS_ORDER) groups[s].sort((a, b) => b.appliedOn.localeCompare(a.appliedOn));
  return groups;
}
