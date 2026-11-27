CREATE TYPE "public"."adapter_type" AS ENUM('ashby', 'lever', 'greenhouse', 'workable', 'workday', 'smartrecruiters', 'recruitee', 'rippling', 'json', 'html', 'browser');--> statement-breakpoint
CREATE TYPE "public"."app_status" AS ENUM('draft', 'applied', 'screening', 'tech_interview', 'test_task', 'final', 'offer', 'rejected', 'withdrawn', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."config_origin" AS ENUM('detect', 'ai', 'manual', 'external');--> statement-breakpoint
CREATE TYPE "public"."filter_result" AS ENUM('pass', 'review');--> statement-breakpoint
CREATE TYPE "public"."job_state" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."owner_type" AS ENUM('company', 'resource');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'ok', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('cron', 'ui', 'manual_gh', 'local');--> statement-breakpoint
CREATE TYPE "public"."source_status" AS ENUM('unconfigured', 'ok', 'suspect', 'broken', 'manual', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('queued', 'running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."task_type" AS ENUM('scan', 'detect', 'test_source', 'ai_setup', 'ai_repair');--> statement-breakpoint
CREATE TYPE "public"."triage" AS ENUM('new', 'apply', 'later', 'skip');--> statement-breakpoint
CREATE TYPE "public"."workplace" AS ENUM('remote', 'hybrid', 'onsite', 'unknown');--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"applied_on" date NOT NULL,
	"verdict" text,
	"company_id" uuid,
	"company_name" text NOT NULL,
	"resource" text,
	"position" text NOT NULL,
	"job_link" text,
	"job_id" uuid,
	"status" "app_status" DEFAULT 'applied' NOT NULL,
	"need_follow_up" boolean DEFAULT false NOT NULL,
	"target_salary" text,
	"contact_person" text,
	"has_test_task" boolean DEFAULT false NOT NULL,
	"start_date" date,
	"prescreening_date" date,
	"hr_call_date" date,
	"tech_interview_date" date,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_job_id_unique" UNIQUE("job_id")
);
--> statement-breakpoint
ALTER TABLE "applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"career_url" text,
	"linkedin_url" text,
	"size" text,
	"interest" text,
	"recruiter_contact" text,
	"tech_contact" text,
	"personal_letter" text,
	"notes" text,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"source_id" text NOT NULL,
	"company_id" uuid,
	"company_name" text NOT NULL,
	"title" text NOT NULL,
	"location" text,
	"workplace" "workplace" DEFAULT 'unknown' NOT NULL,
	"department" text,
	"employment_type" text,
	"salary" text,
	"url" text NOT NULL,
	"description_text" text,
	"posted_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"missed_runs" integer DEFAULT 0 NOT NULL,
	"state" "job_state" DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"filter" "filter_result" NOT NULL,
	"filter_reason" text NOT NULL,
	"score" integer,
	"score_detail" jsonb,
	"triage" "triage" DEFAULT 'new' NOT NULL,
	"triaged_at" timestamp with time zone,
	"applied" boolean DEFAULT false NOT NULL,
	"notified_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "resources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"kind" text,
	"notes" text,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "resources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "run_source_results" (
	"run_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"ok" boolean NOT NULL,
	"job_count" integer DEFAULT 0 NOT NULL,
	"new_count" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"error" text,
	CONSTRAINT "run_source_results_run_id_source_id_pk" PRIMARY KEY("run_id","source_id")
);
--> statement-breakpoint
ALTER TABLE "run_source_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"sources_total" integer DEFAULT 0 NOT NULL,
	"sources_ok" integer DEFAULT 0 NOT NULL,
	"sources_failed" integer DEFAULT 0 NOT NULL,
	"jobs_fetched" integer DEFAULT 0 NOT NULL,
	"jobs_new" integer DEFAULT 0 NOT NULL,
	"jobs_new_matching" integer DEFAULT 0 NOT NULL,
	"jobs_closed" integer DEFAULT 0 NOT NULL,
	"llm_calls" integer DEFAULT 0 NOT NULL,
	"llm_tokens" integer DEFAULT 0 NOT NULL,
	"error" text,
	"task_id" uuid
);
--> statement-breakpoint
ALTER TABLE "runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_type" "owner_type" NOT NULL,
	"company_id" uuid,
	"resource_id" uuid,
	"url" text,
	"adapter" "adapter_type",
	"adapter_config" jsonb,
	"config_origin" "config_origin",
	"enabled" boolean DEFAULT true NOT NULL,
	"status" "source_status" DEFAULT 'unconfigured' NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_ok_at" timestamp with time zone,
	"last_job_count" integer,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_owner_ck" CHECK (("sources"."owner_type" = 'company' and "sources"."company_id" is not null and "sources"."resource_id" is null)
       or ("sources"."owner_type" = 'resource' and "sources"."resource_id" is not null and "sources"."company_id" is null))
);
--> statement-breakpoint
ALTER TABLE "sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "worker_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "task_type" NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "task_status" DEFAULT 'queued' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"log" text DEFAULT '' NOT NULL,
	"result" jsonb,
	"error" text,
	"gh_run_url" text
);
--> statement-breakpoint
ALTER TABLE "worker_tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_source_results" ADD CONSTRAINT "run_source_results_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_source_results" ADD CONSTRAINT "run_source_results_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_task_id_worker_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."worker_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_resource_id_resources_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."resources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "applications_job_link_idx" ON "applications" USING btree ("job_link");--> statement-breakpoint
CREATE INDEX "applications_company_idx" ON "applications" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "applications_status_idx" ON "applications" USING btree ("status");--> statement-breakpoint
CREATE INDEX "applications_match_idx" ON "applications" USING btree (lower("company_name"),lower("position"),"applied_on");--> statement-breakpoint
CREATE UNIQUE INDEX "companies_name_lower_uq" ON "companies" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "jobs_state_triage_idx" ON "jobs" USING btree ("state","triage");--> statement-breakpoint
CREATE INDEX "jobs_company_idx" ON "jobs" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "jobs_source_idx" ON "jobs" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "jobs_first_seen_idx" ON "jobs" USING btree ("first_seen_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "jobs_score_idx" ON "jobs" USING btree ("score" desc nulls last);--> statement-breakpoint
CREATE UNIQUE INDEX "resources_name_lower_uq" ON "resources" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "rsr_source_idx" ON "run_source_results" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "runs_started_idx" ON "runs" USING btree ("started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sources_company_idx" ON "sources" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "sources_resource_idx" ON "sources" USING btree ("resource_id");--> statement-breakpoint
CREATE INDEX "sources_status_idx" ON "sources" USING btree ("status");--> statement-breakpoint
CREATE INDEX "worker_tasks_status_idx" ON "worker_tasks" USING btree ("status","requested_at");