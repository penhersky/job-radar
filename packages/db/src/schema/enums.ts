import { pgEnum } from "drizzle-orm/pg-core";

// docs/data-model.md → Enums (source of truth for names and values).
export const adapterType = pgEnum("adapter_type", [
  "ashby",
  "lever",
  "greenhouse",
  "workable",
  "workday",
  "smartrecruiters",
  "recruitee",
  "rippling",
  "json",
  "html",
  "browser",
]);
export const sourceStatus = pgEnum("source_status", ["unconfigured", "ok", "suspect", "broken", "manual", "disabled"]);
export const ownerType = pgEnum("owner_type", ["company", "resource"]);
export const workplace = pgEnum("workplace", ["remote", "hybrid", "onsite", "unknown"]);
export const jobState = pgEnum("job_state", ["open", "closed"]);
export const filterResult = pgEnum("filter_result", ["pass", "review"]);
export const triage = pgEnum("triage", ["new", "apply", "later", "skip"]);
export const configOrigin = pgEnum("config_origin", ["detect", "ai", "manual", "external"]);
export const runStatus = pgEnum("run_status", ["running", "ok", "partial", "failed"]);
export const runTrigger = pgEnum("run_trigger", ["cron", "ui", "manual_gh", "local"]);
export const taskType = pgEnum("task_type", ["scan", "detect", "test_source", "ai_setup", "ai_repair"]);
export const taskStatus = pgEnum("task_status", ["queued", "running", "succeeded", "failed", "cancelled"]);
export const appStatus = pgEnum("app_status", [
  "draft",
  "applied",
  "screening",
  "tech_interview",
  "test_task",
  "final",
  "offer",
  "rejected",
  "withdrawn",
  "skipped",
]);

export type AppStatus = (typeof appStatus.enumValues)[number];
export type RunTrigger = (typeof runTrigger.enumValues)[number];
export type RunStatus = (typeof runStatus.enumValues)[number];
export type ConfigOrigin = (typeof configOrigin.enumValues)[number];
export type Triage = (typeof triage.enumValues)[number];
export type TaskType = (typeof taskType.enumValues)[number];
export type TaskStatus = (typeof taskStatus.enumValues)[number];
