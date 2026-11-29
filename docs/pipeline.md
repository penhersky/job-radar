# Scan pipeline (`apps/worker/src/runScan.ts`)

## Inputs
`ScanOptions { trigger, taskId?, sourceIds?, dryRun, notify, includeBroken, now }`

## Steps

### 0. Start
- Validate env (zod, `packages/config`). Load `settings.profile` and `settings.candidate` from the DB and validate them.
- Insert a `runs` row with status `running` (skipped in dry-run). If started from a task, set `runs.task_id` and mirror progress lines into `worker_tasks.log` (batched, at most 1 write per second).

### 1. Detection for new sources
For each enabled source with status `unconfigured` and a URL, run `detect()` (static, deterministic). On success, save the adapter and config (`config_origin = detect`) and set status `ok`. On failure, record the attempt (`last_run_at`, the note in `last_error`); scans retry such a source only after **7 days** (an explicit `--source` or `sources:detect` always retries), so the daily run doesn't hammer pages that need M4 adapters or a config import. (Sources are created by the sheet import and by the UI; there's no sync step.)

### 2. Select runnable sources
A source runs when `enabled`, `adapter` is set, `status ∈ {ok, suspect}` (plus `broken` if `includeBroken`), the company's interest isn't in `profile.skipInterestLevels` and the company isn't archived, and it matches `sourceIds` if those were given.

### 3. Fetch
- `p-limit(profile.fetch.concurrency)` (default 4) overall, plus 1 request in flight per host (shared limiter in `packages/adapters/http`).
- Each source has a 60 s budget (120 s for `browser`). Errors are caught per source and become `SourceFetchResult { ok: false }`.
- Launch Playwright lazily, only if a `browser` source runs.

### 4. Normalize (`core/normalize.ts`)
- `title`: trim, collapse whitespace, strip `(m/f/d)`-style noise.
- `url`: absolute; lowercase host; drop the fragment; remove tracking params (`utm_*`, `lever-source`, `source`, `ref`, `src`, `gh_src`; `gh_jid` only if the path already holds the id); no trailing slash.
- `workplace`: ATS field → `isRemote` → regexes on location and title → `unknown`.
- `key` as in `data-model.md`. Dedupe within a source.
- Run `validateExtraction` on each source's output (see `ai-setup-repair.md`). A failure counts as a `parse` error.

### 5. Source health (`core/health.ts`, pure)
`(prev: SourceRef, result) → { status, consecutiveFailures, lastError, trusted }`
| Situation | New status | `trusted` (may close jobs) |
|---|---|---|
| ok, count > 0 | `ok`, failures = 0 | yes |
| ok, count = 0, previous count 0 or unknown | `ok` | yes |
| ok, count = 0, previous count ≥ 3 | `suspect`, failures + 1 | **no** |
| error, failures + 1 = 1 | `suspect` | no |
| error, failures + 1 ≥ 2 | `broken` | no |

### 6. Diff (`core/diff.ts`, pure)
`(stored: StoredJobLite[], current: NormalizedJob[], trusted: Set<sourceId>, now) → { newJobs, seen, missing, reopened }`
- `new`: keys not stored. A stored `closed` job that reappears → **reopen** (`state = open`, `missed_runs = 0`, `closed_at = null`) without a new notification.
- `seen`: `last_seen_at = now`, `missed_runs = 0`, and update the title and location if they changed.
- `missing`: open jobs of **trusted** sources not in `current` → `missed_runs + 1`; at **≥ 2**, set `state = closed` and `closed_at = now`.
- Jobs of untrusted sources: untouched.

Rule-rejected jobs aren't stored, so they're re-evaluated every run. That's cheap and intended: when filters change in Settings, previously rejected jobs get a second chance.

### 7. Filter (`core/filter.ts`)
See `filtering-scoring.md`. `reject` → dropped; `pass`/`review` → continue.

### 8. Score (M6, deferred; skipped while `profile.scoring.enabled` is false; `packages/ai/scorer.ts`)
Eligible: new jobs, plus open jobs with `score IS NULL` and `triage = 'new'` from earlier runs (left over when a cap was hit). Order by interest (`profile.interestOrder`) then recency. At most `scoring.maxCallsPerRun` calls, 2 at a time.

### 9. Applied matching (`core/applied.ts`)
Normalized `applications.job_link` set (a trailing `/apply` or `/application` is ignored), plus `lower(company_name)|lower(normalized title)`. A match sets `applied = true` and links `applications.job_id` if it's empty and no other application holds that job (`job_id` is unique). Runs after the inserts over **all** open jobs with `applied = false`, so older jobs that match applications added later are caught too. Dry-run matches only the new jobs, in memory.

### 10. Write (DB transaction per stage)
1. Insert new jobs (`ON CONFLICT (key) DO NOTHING`, which guards against races).
2. Update seen, missing, closed and reopened jobs (batched `UPDATE … FROM (VALUES …)`).
3. Update source state.
4. Insert `run_source_results`.
In dry-run, print a summary table instead.

### 11. Notify
Digest candidates: `state = open`, `notified_at IS NULL`, `applied = false`, `triage = 'new'`, and (`score ≥ minScoreToNotify` OR `score IS NULL` OR `filter = review`). The model is `core/digest.ts` (`buildDigest`); `packages/notify` renders and sends it (`apps/worker/src/scan/digest.ts` glues them).
- "Needs attention" lists sources that **turned** `broken` in this run (previous status ≠ `broken`), so a source that stays broken isn't reported every day.
- On Mondays (in `profile.notify.timezone`, `core/digest.ts → isMondayIn`) it also carries a weekly line with the counts of enabled `unconfigured` and `manual` sources (`countSourcesByStatus`), linked to the Sources board. The line never makes a digest non-empty by itself: a quiet Monday stays silent.
- Send the Telegram digest; links point to the job URL, with an "Open inbox" link to `APP_URL/inbox`. Messages go out in order, ~1 s apart.
- After **each** delivered message, set `notified_at = now` for the jobs it lists (the last message also carries the jobs counted under "+N lower-scored"). A failure part-way therefore never re-sends delivered jobs.
- On failure, log it, set the run status to `partial` with `runs.error = "notify: …"`, and leave the rest with `notified_at` null so the next run retries.
- Nothing new and nothing broke → no message unless `profile.notify.notifyWhenEmpty`.
- `profile.notify.enabled: false` (Settings → "Send the daily digest") → nothing is sent and nothing is marked notified; the jobs go out with the first digest after it's switched back on.
- Dry-run (with notify on) prints the messages it would send, including the new jobs it found, instead of sending.

### 12. Finish
Update the `runs` counters and status: `ok`, `partial` (some sources failed or notification failed) or `failed` (unhandled error; still try to finish the row). The `scan` command sends a short Telegram alert for any unhandled error, including a DB that can't be reached (e.g. a paused Supabase project), with the GitHub run link when there is one; credentials in the error text are redacted. If started from a task, set the task to `succeeded` or `failed` with `result = { runId }`. Delete `run_source_results` older than 90 days.

## Idempotency and concurrency
- New-job inserts use `ON CONFLICT DO NOTHING`; notifications are tracked per job (`notified_at`). A crash at any point is safe to re-run.
- Concurrent scans: take a Postgres advisory lock (`pg_try_advisory_lock(hashtext('job-radar-scan'))`). If it's taken, exit with "scan already running" (and mark the task `cancelled`). The GitHub `concurrency` group is a second guard.

## Logging
pino. JSON in CI, pretty locally. One line per source `{source, adapter, ok, count, new, ms, error?}`, then a summary line. The same lines (short form) go to `worker_tasks.log` when there's a task.
