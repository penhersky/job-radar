import type { CsvColumn } from "@job-radar/core";
import { listApplications, type ApplicationListItem } from "@job-radar/db";
import { ApplicationsQuery } from "@/lib/api/contracts";
import { csvResponse } from "@/lib/server/csv";
import { getRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const COLUMNS: CsvColumn<ApplicationListItem>[] = [
  { header: "Date", value: (a) => a.appliedOn },
  { header: "Verdict", value: (a) => a.verdict },
  { header: "Company name", value: (a) => a.companyName },
  { header: "Resource", value: (a) => a.resource },
  { header: "Position", value: (a) => a.position },
  { header: "Job link", value: (a) => a.jobLink },
  { header: "Status", value: (a) => a.status },
  { header: "Need follow up", value: (a) => a.needFollowUp },
  { header: "Target salary", value: (a) => a.targetSalary },
  { header: "Contact person", value: (a) => a.contactPerson },
  { header: "Has test task", value: (a) => a.hasTestTask },
  { header: "Start date", value: (a) => a.startDate },
  { header: "Prescreening date", value: (a) => a.prescreeningDate },
  { header: "HR/Recruiter call date", value: (a) => a.hrCallDate },
  { header: "Technical interview date", value: (a) => a.techInterviewDate },
  { header: "Notes", value: (a) => a.notes },
];

/**
 * Settings → "Export applications CSV" (the /applications filters apply). Columns follow the old
 * sheet; unmapped sheet columns kept in `extra` come last, one column per key.
 */
export const GET = getRoute(ApplicationsQuery, async ({ db, query }) => {
  const rows = await listApplications(db, query);
  const extraKeys = [...new Set(rows.flatMap((a) => Object.keys(a.extra)))];
  const columns = [...COLUMNS, ...extraKeys.map((k): CsvColumn<ApplicationListItem> => ({ header: k, value: (a) => a.extra[k] }))];
  return csvResponse("applications", columns, rows);
});
