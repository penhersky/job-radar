import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { tstz } from "./columns";
import { runStatus, runTrigger, taskStatus, taskType } from "./enums";
import { sources } from "./sources";

/** The UI → worker bridge. */
export const workerTasks = pgTable(
  "worker_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: taskType("type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    status: taskStatus("status").notNull().default("queued"),
    requestedAt: tstz("requested_at").notNull().defaultNow(),
    startedAt: tstz("started_at"),
    finishedAt: tstz("finished_at"),
    /** Append-only progress lines. */
    log: text("log").notNull().default(""),
    result: jsonb("result"),
    error: text("error"),
    ghRunUrl: text("gh_run_url"),
  },
  (t) => [index("worker_tasks_status_idx").on(t.status, t.requestedAt)],
).enableRLS();

export const runs = pgTable(
  "runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trigger: runTrigger("trigger").notNull(),
    startedAt: tstz("started_at").notNull().defaultNow(),
    finishedAt: tstz("finished_at"),
    status: runStatus("status").notNull().default("running"),
    sourcesTotal: integer("sources_total").notNull().default(0),
    sourcesOk: integer("sources_ok").notNull().default(0),
    sourcesFailed: integer("sources_failed").notNull().default(0),
    jobsFetched: integer("jobs_fetched").notNull().default(0),
    jobsNew: integer("jobs_new").notNull().default(0),
    jobsNewMatching: integer("jobs_new_matching").notNull().default(0),
    jobsClosed: integer("jobs_closed").notNull().default(0),
    llmCalls: integer("llm_calls").notNull().default(0),
    llmTokens: integer("llm_tokens").notNull().default(0),
    error: text("error"),
    taskId: uuid("task_id").references(() => workerTasks.id, { onDelete: "set null" }),
  },
  (t) => [index("runs_started_idx").on(t.startedAt.desc())],
).enableRLS();

/** One row per source per run. Retention: 90 days (by runs.started_at). */
export const runSourceResults = pgTable(
  "run_source_results",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    ok: boolean("ok").notNull(),
    jobCount: integer("job_count").notNull().default(0),
    newCount: integer("new_count").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    error: text("error"),
  },
  (t) => [primaryKey({ columns: [t.runId, t.sourceId] }), index("rsr_source_idx").on(t.sourceId)],
).enableRLS();
