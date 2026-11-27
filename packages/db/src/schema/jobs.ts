import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { auditColumns, tstz } from "./columns";
import { companies } from "./companies";
import { filterResult, jobState, triage, workplace } from "./enums";
import { sources } from "./sources";

/** Only jobs that passed the rule filter (pass/review) are stored. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `${adapter}:${source_id}:${externalId}` or `url:${sha1(normalizedUrl).slice(0,16)}` */
    key: text("key").notNull().unique(),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    companyName: text("company_name").notNull(),
    title: text("title").notNull(),
    location: text("location"),
    workplace: workplace("workplace").notNull().default("unknown"),
    department: text("department"),
    employmentType: text("employment_type"),
    salary: text("salary"),
    url: text("url").notNull(),
    descriptionText: text("description_text"),
    postedAt: tstz("posted_at"),
    firstSeenAt: tstz("first_seen_at").notNull(),
    lastSeenAt: tstz("last_seen_at").notNull(),
    missedRuns: integer("missed_runs").notNull().default(0),
    state: jobState("state").notNull().default("open"),
    closedAt: tstz("closed_at"),
    filter: filterResult("filter").notNull(),
    filterReason: text("filter_reason").notNull(),
    score: integer("score"),
    scoreDetail: jsonb("score_detail"),
    triage: triage("triage").notNull().default("new"),
    triagedAt: tstz("triaged_at"),
    applied: boolean("applied").notNull().default(false),
    notifiedAt: tstz("notified_at"),
    notes: text("notes"),
    ...auditColumns,
  },
  (t) => [
    index("jobs_state_triage_idx").on(t.state, t.triage),
    index("jobs_company_idx").on(t.companyId),
    index("jobs_source_idx").on(t.sourceId),
    index("jobs_first_seen_idx").on(t.firstSeenAt.desc()),
    index("jobs_score_idx").on(sql`${t.score} desc nulls last`),
  ],
).enableRLS();
