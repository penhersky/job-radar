import { sql } from "drizzle-orm";
import { boolean, date, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { auditColumns } from "./columns";
import { companies } from "./companies";
import { appStatus } from "./enums";
import { jobs } from "./jobs";

/** Mirrors the sheet's Applications tab. Dates are `YYYY-MM-DD` strings. */
export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appliedOn: date("applied_on", { mode: "string" }).notNull(),
    verdict: text("verdict"),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    companyName: text("company_name").notNull(),
    resource: text("resource"),
    position: text("position").notNull(),
    /** Normalized URL. */
    jobLink: text("job_link"),
    jobId: uuid("job_id")
      .unique()
      .references(() => jobs.id, { onDelete: "set null" }),
    status: appStatus("status").notNull().default("applied"),
    needFollowUp: boolean("need_follow_up").notNull().default(false),
    targetSalary: text("target_salary"),
    contactPerson: text("contact_person"),
    hasTestTask: boolean("has_test_task").notNull().default(false),
    startDate: date("start_date", { mode: "string" }),
    prescreeningDate: date("prescreening_date", { mode: "string" }),
    hrCallDate: date("hr_call_date", { mode: "string" }),
    techInterviewDate: date("tech_interview_date", { mode: "string" }),
    /** Sheet columns without a mapping, keyed by original header. */
    extra: jsonb("extra").$type<Record<string, string>>().notNull().default({}),
    notes: text("notes"),
    ...auditColumns,
  },
  (t) => [
    index("applications_job_link_idx").on(t.jobLink),
    index("applications_company_idx").on(t.companyId),
    index("applications_status_idx").on(t.status),
    index("applications_match_idx").on(sql`lower(${t.companyName})`, sql`lower(${t.position})`, t.appliedOn),
  ],
).enableRLS();
