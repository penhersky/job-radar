import { APP_STATUSES } from "@/lib/api/contracts";

export type AppStatus = (typeof APP_STATUSES)[number];

/** Pipeline order (board columns, selects). */
export const APP_STATUS_ORDER: readonly AppStatus[] = APP_STATUSES;

export const APP_STATUS_LABEL: Record<AppStatus, string> = {
  draft: "Draft",
  applied: "Applied",
  screening: "Screening",
  tech_interview: "Tech interview",
  test_task: "Test task",
  final: "Final",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  skipped: "Skipped",
};

/** Closed outcomes are shown muted. */
export const APP_STATUS_CLOSED: ReadonlySet<AppStatus> = new Set(["rejected", "withdrawn", "skipped"]);
