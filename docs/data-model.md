# Data model (Postgres + Drizzle, `packages/db`)

This is the source of truth for table and column names. Conventions: snake_case columns, `uuid` PKs (`defaultRandom()`) except `sources.id` (a readable slug), `timestamptz` everywhere, and `created_at`/`updated_at` on user-editable tables. Use Postgres enums for small closed sets.

**Supabase / RLS:** all tables live in `public` and every one is declared with `.enableRLS()` and **no policies**. Supabase's Data API (PostgREST, anon/authenticated keys) can therefore read and write nothing; our app connects as the `postgres` role, which bypasses RLS. Also switch the Data API off for `public` in the dashboard. Migrations are Drizzle's only (no `supabase/migrations`).

## Enums
```ts
adapter_type:   ashby | lever | greenhouse | workable | workday | smartrecruiters | recruitee | rippling | json | html | browser
source_status:  unconfigured | ok | suspect | broken | manual | disabled
owner_type:     company | resource
workplace:      remote | hybrid | onsite | unknown
job_state:      open | closed
filter_result:  pass | review
triage:         new | apply | later | skip          -- 'new' = untriaged
config_origin:  detect | ai | manual | external   -- external = imported via paste / config API / sources:set-config
run_status:     running | ok | partial | failed
run_trigger:    cron | ui | manual_gh | local
task_type:      scan | detect | test_source | ai_setup | ai_repair
task_status:    queued | running | succeeded | failed | cancelled
app_status:     draft | applied | screening | tech_interview | test_task | final | offer | rejected | withdrawn | skipped
```

## Tables

### companies
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| name | text unique (case-insensitive: unique index on `lower(name)`) | |
| career_url | text null | |
| linkedin_url | text null | |
| size | text null | Free text from the sheet (`Medium (40-100)`, …); the UI offers the known values |
| interest | text null | `Interst`, `Can be`, `Need replase`, … kept as-is; editable |
| recruiter_contact | text null | Sheet "Potential Recruter" (often a LinkedIn URL) |
| tech_contact | text null | Sheet "Technicl Person" |
| personal_letter | text null | Sheet "Personal Letters" |
| notes | text null | |
| archived | bool default false | |

`Count of Applications` isn't stored; it's computed with `count(applications)`.

### resources
Recruiting agencies and other job sources.
| id uuid · name text unique · url text null · kind text null (`agency`, `board`, `other`) · notes text null · archived bool |

### sources
| column | type | notes |
|---|---|---|
| id | text pk | slug: `slug(owner name)` plus `-2`, `-3` for extra sources. Immutable |
| owner_type | owner_type | |
| company_id | uuid fk null | set when owner_type = company |
| resource_id | uuid fk null | set when owner_type = resource (check constraint: exactly one set) |
| url | text null | |
| adapter | adapter_type null | |
| adapter_config | jsonb null | validated with the adapter's zod schema on write |
| config_origin | config_origin null | |
| enabled | bool default true | |
| status | source_status default 'unconfigured' | |
| last_run_at, last_ok_at | timestamptz null | |
| last_job_count | int null | raw count before filtering |
| consecutive_failures | int default 0 | |
| last_error | text null | ≤ 500 chars |
| notes | text null | |

When `companies.career_url` changes (UI edit, `PATCH /api/companies/:id`), the route handler updates the main source's `url`, clears `adapter` and `adapter_config`, and sets status `unconfigured`.

### jobs
Only jobs that passed the rule filter (`pass`/`review`) are stored.
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| key | text unique | `${adapter}:${source_id}:${externalId}` or `url:${sha1(normalizedUrl).slice(0,16)}` (sync sha1 from `@noble/hashes`, because `core` also runs in the browser) |
| source_id | text fk | |
| company_id | uuid fk null | the source's company; for agencies null unless matched by name |
| company_name | text | display name (agencies: hiring company if known, else agency name) |
| title | text | |
| location | text null | |
| workplace | workplace | |
| department, employment_type, salary | text null | |
| url | text | normalized |
| description_text | text null | ≤ 8k chars |
| posted_at | timestamptz null | |
| first_seen_at, last_seen_at | timestamptz | |
| missed_runs | int default 0 | |
| state | job_state default 'open' | |
| closed_at | timestamptz null | |
| filter | filter_result | |
| filter_reason | text | |
| score | int null | 0–100 |
| score_detail | jsonb null | full `ScoreSchema` output |
| triage | triage default 'new' | |
| triaged_at | timestamptz null | |
| applied | bool default false | true if linked to an application or matched by URL |
| notified_at | timestamptz null | |
| notes | text null | |

Indexes: `(state, triage)`, `(company_id)`, `(first_seen_at desc)`, `(score desc nulls last)`.

### applications
Mirrors the sheet's Applications tab and adds structure.
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| applied_on | date | sheet `Date` |
| verdict | text null | sheet `Verdict` (`Not bad`, `Skip`, …) |
| company_id | uuid fk null | matched by name on import or creation |
| company_name | text | always set (sheet `Compnay name`) |
| resource | text null | sheet `Resource` (`Company site`, `jobgether`, `Email`, …) |
| position | text | |
| job_link | text null | normalized URL |
| job_id | uuid fk null unique | set when created from a job (Apply) or matched on import |
| status | app_status default 'applied' | sheet `Staus` mapped: empty → applied, `skiped` → skipped, unknown → applied plus the original kept in `extra` |
| need_follow_up | bool default false | |
| target_salary | text null | |
| contact_person | text null | |
| has_test_task | bool default false | |
| start_date, prescreening_date, hr_call_date, tech_interview_date | date null | |
| extra | jsonb default '{}' | any sheet columns without a mapping, keyed by original header |
| notes | text null | |

### runs
| id uuid · trigger run_trigger · started_at · finished_at · status run_status · sources_total · sources_ok · sources_failed · jobs_fetched · jobs_new · jobs_new_matching · jobs_closed · llm_calls · llm_tokens · error text null · task_id uuid fk null |

### run_source_results
One row per source per run (the Runs detail page and health history).
| run_id fk · source_id fk · ok bool · job_count int · new_count int · duration_ms int · error text null | pk (run_id, source_id) |
Retention: delete rows older than 90 days at the end of each scan.

### worker_tasks
The UI → worker bridge.
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| type | task_type | |
| payload | jsonb | e.g. `{sourceId}`, `{sourceIds?: string[]}`, or for testing an imported browser config `{sourceId, adapter, config, notes?, saveOnPass: true}` |
| status | task_status default 'queued' | |
| requested_at, started_at, finished_at | timestamptz | |
| log | text default '' | append-only progress lines (`[12:03:01] fetching ashby:elevenlabs…`) |
| result | jsonb null | e.g. a config proposal: `{adapter, config, preview: RawJob[], count, validation}` (from a browser `test_source` of an imported config, or an AI setup in M6) |
| error | text null | |
| gh_run_url | text null | set by the worker from `GITHUB_SERVER_URL/GITHUB_REPOSITORY/actions/runs/GITHUB_RUN_ID` |

Stale guard: tasks `queued` for more than 10 minutes, or `running` for more than 30 minutes, are shown as "stuck" in the UI and can be cancelled.

### settings
| key text pk · value jsonb · updated_at |
Keys: `profile` (zod `ProfileSchema`, same shape as `config/profile.example.yaml`) and `candidate` (`{ markdown: string }`). Seeded from the example files by `pnpm db:seed` if they're missing. Saved from the Settings page with `PUT /api/settings/:key` (`saveSetting` parses the value first). `profile.notify.enabled` (default true) switches the Telegram digest off: the scan sends nothing and leaves `notified_at` empty, so those jobs go out once it's back on.

### auth
None in our schema. Supabase Auth keeps users and sessions in its own `auth` schema; we never query it from `packages/db`. The single allowed user is decided by `ALLOWED_EMAILS` in `apps/web/lib/auth.ts`. The config import API uses one env token (`CONFIG_API_TOKEN`), so there is no token table either.

---

## Domain types (`packages/core/src/types.ts`)
Core works with plain TS types; `packages/db` maps rows to and from them.
```ts
export type AdapterType = "ashby"|"lever"|"greenhouse"|"workable"|"workday"|"smartrecruiters"|"recruitee"|"rippling"|"json"|"html"|"browser";
export type SourceStatus = "unconfigured"|"ok"|"suspect"|"broken"|"manual"|"disabled";
export type Workplace = "remote"|"hybrid"|"onsite"|"unknown";

export interface SourceRef {
  id: string; ownerType: "company"|"resource"; ownerName: string;
  url: string | null; adapter: AdapterType | null; adapterConfig: unknown;
  enabled: boolean; status: SourceStatus;
  lastJobCount?: number; consecutiveFailures: number;
  interest?: string | null;               // joined from companies
}

export interface RawJob {                 // adapter output, minimal
  externalId?: string; title: string; url: string;
  location?: string; isRemote?: boolean; workplaceHint?: string;
  department?: string; employmentType?: string; salary?: string;
  postedAt?: string; descriptionText?: string; company?: string;
}

export interface NormalizedJob extends Omit<RawJob,"workplaceHint"> {
  key: string; sourceId: string; companyName: string; workplace: Workplace; url: string;
}

export interface StoredJobLite {          // what diff needs
  key: string; sourceId: string; state: "open"|"closed"; missedRuns: number;
  title: string; location?: string | null;
}

export interface SourceFetchResult { sourceId: string; ok: boolean; jobs: RawJob[]; error?: string; durationMs: number; }
```

## Repositories (`packages/db/src/repos/*.ts`)
Plain async functions grouped by entity, shared by web and worker, e.g. `jobsRepo.listInbox(filters)`, `jobsRepo.applyDiff(diff, now)`, `sourcesRepo.saveConfig(id, adapter, config, origin)`, `tasksRepo.appendLog(id, line)`. Keep SQL in `db`; apps never build queries inline.

---

## Seed and sheet import (`pnpm db:seed [--file <sheet.xlsx>] [--dry-run]`)
`pnpm db:seed` runs the worker's `seed` command in one transaction: it inserts the `settings` defaults from `config/*.example.*` if missing, and, when `--file` is given, imports the sheet. It's idempotent (upserts), so it can be re-run after editing the sheet. Tab names are options with defaults: `--companies-tab Companies --resources-tab Resources --applications-tab Applications` (verify the real names in M1).
- **Input:** the Google Sheet downloaded as Excel (File → Download → Microsoft Excel (.xlsx)), saved locally, e.g. `data/sheet.xlsx` (`data/` is gitignored). Read with `exceljs`; no Google Cloud credentials. `pnpm worker sheet:inspect --file <sheet.xlsx>` prints tab names and headers.
- Find headers by normalized name (`lowercase`, strip non-alphanumerics) with aliases, because headers have typos. For URL columns, prefer the cell's `hyperlink` over its displayed text. Date cells may be real Excel dates or `dd.MM.yyyy` text; accept both.
Verified against the real workbook on 2026-11-27 (tabs: `Applications` 138 real rows, `Companies` 70, `Resources` 42, plus `Letters` and `Leads`, which aren't imported). Placeholders `-`, `—`, `n/a` count as empty.
- **Companies** headers: `Name`, `Career Page`, `Size`, `Interest Level`, `Linkedin`, `Potential Recruter`, `Technicl Person`, `Count of Applucations` (ignored; also accepts `Count of Applications`), `Personal Letters`. Upsert by `lower(name)`, then create one `sources` row per company (status `manual` if there's no career URL or it's a LinkedIn URL). Size values: `Very-small (1-12)` … `Corporation (2k+)`; interest: `Interst`, `Can be`, `Need replase`.
- **Resources** headers: `Name`, `Relevancr`, `Location`, `Link`. `resources` has no `extra`, so other columns become note lines (`Relevancr: Low`, `Location: Netherlands`). A row without a name is named after its link's domain. Create sources the same way.
- **Applications** headers: `Date`, `Verdict`, `Compnay name`, `Resource`, `Position`, `Job link`, `Staus`, `Need folow up`, `Target salery`, `Contact person`, `Has test task`, `Start Date`, `Prescreening Date`, `HR/Recruter Call Date`, `Technical Interview Date`; unmapped → `extra`: `Trila day`, `Client Call`, `Manager`, `Offer`, `Rejected on`, `To learn` (`Notes` → `notes`). Dates are real Excel dates (text `dd.MM.yyyy` also accepted). Job links are cell hyperlinks.
  - Status mapping: empty → applied, `Requested` → applied, `skiped` → skipped, `Stoped` → withdrawn, `In progress` → screening, `Rejected` → rejected; unknown → applied. Whenever the sheet's wording isn't literally the enum value, it's kept in `extra.Staus`.
  - Rows with a position but no company (aggregator/LinkedIn postings) are imported as `Unknown (via <Resource>)`. Rows with only a date are blank and skipped silently.
  - Upsert key: (normalized `job_link`, `applied_on`), else `(lower(company_name), lower(position), applied_on)`. The date is part of the key because the sheet has separate entries for the same posting on different days. Link `company_id` by name.
- Print a report: counts inserted, updated, unchanged and skipped, plus rows with problems. `--dry-run` runs the whole import in a transaction and rolls it back.
