import type { CsvColumn } from "@job-radar/core";
import { listJobsForExport, type JobListItem } from "@job-radar/db";
import { JobsExportQuery } from "@/lib/api/contracts";
import { kyivDateTime } from "@/lib/format";
import { csvResponse } from "@/lib/server/csv";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const at = (d: Date | null) => (d ? kyivDateTime(d) : null);

const COLUMNS: CsvColumn<JobListItem>[] = [
  { header: "Company", value: (j) => j.companyName },
  { header: "Title", value: (j) => j.title },
  { header: "Location", value: (j) => j.location },
  { header: "Workplace", value: (j) => j.workplace },
  { header: "Department", value: (j) => j.department },
  { header: "Employment type", value: (j) => j.employmentType },
  { header: "Salary", value: (j) => j.salary },
  { header: "URL", value: (j) => j.url },
  { header: "State", value: (j) => j.state },
  { header: "Triage", value: (j) => j.triage },
  { header: "Applied", value: (j) => j.applied },
  { header: "Filter", value: (j) => j.filter },
  { header: "Filter reason", value: (j) => j.filterReason },
  { header: "Score", value: (j) => j.score },
  { header: "Interest", value: (j) => j.interest },
  { header: "Size", value: (j) => j.size },
  { header: "Source", value: (j) => j.sourceId },
  { header: "Posted", value: (j) => at(j.postedAt) },
  { header: "First seen (Kyiv)", value: (j) => at(j.firstSeenAt) },
  { header: "Last seen (Kyiv)", value: (j) => at(j.lastSeenAt) },
  { header: "Closed (Kyiv)", value: (j) => at(j.closedAt) },
  { header: "Notes", value: (j) => j.notes },
];

/** Settings → "Export jobs CSV": every job (open and closed) unless filtered like /jobs. */
export const GET = getRoute(JobsExportQuery, async ({ db, query }) =>
  csvResponse("jobs", COLUMNS, await listJobsForExport(db, { ...query, state: query.state ?? "all" })),
);
