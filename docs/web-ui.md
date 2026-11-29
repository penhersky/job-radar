# Web UI (`apps/web`)

Next.js App Router (latest stable), Tailwind + shadcn/ui, TanStack Table for data tables, and zod-validated forms: `useState` plus `safeParse` with the same contract schemas the route handlers use (no react-hook-form). Kanban drag and drop: `@dnd-kit/core`. Comboboxes: shadcn `command` (cmdk).

## Data access: API routes only (D15)
- The UI never touches the DB. Pages and components read and write through the route handlers in `app/api/**`, using the typed client `lib/api/client.ts`. Query/body schemas and response types live in `lib/api/contracts.ts` (browser-safe; the handlers validate with the same schemas).
- Client data layer: **TanStack Query** (from M3) on top of `lib/api/client.ts`: queries keyed by route + query, mutations invalidate the affected keys, optimistic updates via `onMutate` (Inbox triage), polling via `refetchInterval` for worker tasks.
- Route handlers are thin: `getRoute(querySchema, handler)` from `lib/server/route.ts` = auth guard → zod validation (unknown params → 400) → repository call → JSON (`NotFoundError` → 404, else 500). Writes get the same treatment with a body schema (M3).
- Only `app/api/**` and `lib/server/**` may import `@job-radar/db` (lint; `import type` is allowed so the UI can share response types). `lib/server/**` imports `server-only`.
- Route handlers use `route({ query?, body?, auth? }, handler)` from `lib/server/route.ts` (`getRoute` / `writeRoute` are shorthands): auth → zod query (unknown params → 400) → JSON body (invalid → 400) → handler → JSON. `NotFoundError` → 404, `ConflictError` (from `packages/db`) → 409, `BadRequestError` → 400, else 500. Return `reply(status, body)` for 201/202. All `/api` responses are `Cache-Control: private, no-store`.
- Client: `lib/api/client.ts` (`api.*`), TanStack Query hooks in `lib/query/hooks.ts` (keys in `lib/query/keys.ts`). A 401 from any call fires an event and the app providers send the user to `/login`.

### Routes
| Route | Query | Response |
|---|---|---|
| `GET /api/companies` | `includeArchived`, `q` | `{ items: CompanyOverview[] }` (source chips, open jobs, applications count) |
| `GET /api/companies/:id` | — | `{ company, sources, applications, jobs: { open, closed } }` |
| `GET /api/sources` | `status` (multi), `ownerType`, `companyId` | `{ items: SourceOverview[] }` |
| `GET /api/sources/:id` | — | `{ source (incl. adapterConfig, notes), history: last 30 run results }` |
| `GET /api/jobs` | `state` (open\|closed\|all, default open), `triage` (multi), `filter`, `sourceId`, `companyId`, `q`, `minScore`, `applied`, `sort` (firstSeen\|lastSeen\|score\|company), `page`, `pageSize` (≤ 200) | `{ items, total, page, pageSize }` |
| `GET /api/jobs/:id` | — | the full job (incl. description, score detail) |
| `GET /api/runs` | `limit` | `{ items: Run[] }` |
| `GET /api/runs/:id` | — | `{ run, results }` |
| `GET /api/applications` | `status` (multi), `needFollowUp`, `companyId`, `appliedFrom`, `appliedTo` (`YYYY-MM-DD`), `q` (company or position) | `{ items }` |
| `GET /api/applications/:id` | — | the application row (incl. `extra`) |
| `GET /api/settings` | — | `{ profile (defaults filled in), candidate, updatedAt }` |
| `GET /api/export/jobs` | the `/api/jobs` filters without paging; `state` defaults to `all` | CSV download |
| `GET /api/export/applications` | the `/api/applications` filters | CSV download (sheet column names; `extra` keys as extra columns) |
| `GET /api/health` | — | `{ ok, latencyMs }` (public) |
| `PATCH /api/jobs/:id` | body `{ triage?, notes? }` | `{ ok }` (`triaged_at` set; back to `new` clears it) |
| `POST /api/jobs/triage` | body `{ ids (≤ 200), triage }` | `{ updated }` |
| `POST /api/applications` | body `{ jobId }` | 201 `{ id }`: a `draft` application; the job becomes `apply` + `applied`. 409 if the job already has one |
| `POST /api/applications` | body: a manual application (`companyName`, `position`, `appliedOn`, optional `companyId` and the other fields) | 201 `{ id }`; without `companyId` the company is linked by name |
| `PATCH /api/applications/:id` | body: any application field except `extra` | `{ ok }` (the drawer, a board move) |
| `PUT /api/settings/:key` | `profile` or `candidate`; body: the whole value | `{ ok, updatedAt }`; 400 with issue paths (`filters.titles.include.2: invalid regex: …`) |
| `POST /api/settings/telegram-test` | — | `{ ok }`; 503 when `TELEGRAM_*` isn't set for the web app, 502 when Telegram refuses |
| `DELETE /api/applications/:id` | — | `{ jobId }`: undo Apply (only a draft created from a job; else 409) |
| `POST /api/companies` | body `{ name, careerUrl?, linkedinUrl?, size?, interest?, … }` | 201 `{ id, sourceId }` (409 on a duplicate name; a LinkedIn or missing career URL → source `manual`) |
| `PATCH /api/companies/:id` | body: any company field, `archived` | `{ ok }`; a new career URL resets the main source |
| `PATCH /api/sources/:id` | body `{ enabled?, status?: manual or unconfigured, notes? }` | `{ ok }` |
| `POST /api/sources/:id/detect` | `mode` (validate or save) | `{ detection, verified, jobCount, note, saved, timedOut? }`; `save` re-runs detection server-side and stores a verified result (`config_origin = detect`) |
| `POST /api/sources/:id/test` | — | a proposal for the current config (count, first 20 jobs with filter results, validation), or `{ timedOut: true }` |
| `POST /api/sources/:id/config` | `mode`; body: config envelope | session **or** bearer `CONFIG_API_TOKEN`; see `adapters.md → External config import` |
| `POST /api/tasks` | body `{ type: scan, detect or test_source, payload }` | 201 `{ task, created: true }`, or 200 with the already running task |
| `GET /api/tasks` | `type` | `{ items }`: queued/running tasks (stale ones are failed first) |
| `GET /api/tasks/:id` | — | the task (status, log, result, `ghRunUrl`) |

Multi-value params accept repeats or commas (`?triage=new&triage=later`, `?status=ok,broken`). `GET /api/jobs` also takes `companyQ`, `workplace` (multi) and `interest` (multi) for the Inbox filters. `GET /api/jobs/:id` includes `applicationId` (the linked application, or null). A handler may return a `Response` (CSV), which is passed through with `no-store`.

CSV exports (`lib/server/csv.ts` → core `toCsv`): UTF-8 with a BOM, every field quoted, CRLF, timestamps as `YYYY-MM-DD HH:mm` in Kyiv, booleans `TRUE`/`FALSE`. Cells that a spreadsheet would run as a formula get a leading `'`. File names carry the Kyiv date (`jobs-2026-11-29.csv`).

## Auth (Supabase Auth, Google only)
- Google sign-in through Supabase Auth (`@supabase/ssr` 0.12), allowed only for emails in `ALLOWED_EMAILS` (comma-separated, compared lowercase; `lib/allowlist.ts`). The interim passkey of M1–M2 was removed.
- `/login` → `signInWithOAuth({ provider: "google", options: { redirectTo: <origin>/auth/callback } })` (`components/google-sign-in.tsx`).
- `app/auth/callback/route.ts` → `exchangeCodeForSession(code)` → if the email isn't allowed: `signOut()` and redirect to `/login?error=not-allowed`. The redirect uses `x-forwarded-host` behind Netlify's proxy and only relative `next` paths.
- `lib/supabase/server.ts` and `client.ts` create the clients. The server verifies the user with `supabase.auth.getClaims()` (JWT checked; never `getSession()` alone). `lib/auth.ts` → `requireUser()` for the `(app)` layout: anonymous → `/login`; a disallowed account → `/auth/signout?error=not-allowed`.
- `proxy.ts` (Next.js 16 renamed `middleware.ts`) refreshes the session cookie on every request and redirects anonymous **page** requests to `/login`. `/login`, `/auth/*` and `/api/*` are not redirected (API routes answer 401 themselves); `/api/health`, `/api/config/*` and `/api/sources/*/config` are outside the matcher. If the Supabase env is missing or still the placeholder, pages go to `/login?error=auth-config` instead of crashing.
- The API guard (`lib/server/auth.ts` → `authorizeApiRequest`) is the same check: every `app/api/**` handler (except `/api/health` and the token-protected config API) answers 401 for anonymous or disallowed users. The config API (`authorizeConfigRequest`) takes `Authorization: Bearer <CONFIG_API_TOKEN>` (constant-time compare; 503 when the token isn't set) **or** the session, so the UI's Paste config uses the same route. supabase-js is used **only** for auth.
- Sign out: the top bar's button posts to `/auth/signout`.

## Layout
A left sidebar (Inbox · Jobs · Companies · Sources · Applications · Runs · Settings), and a top bar with the **last run status chip** (time, ok/partial/failed, new count) and a **"Run scan"** button. Light and dark themes come from shadcn defaults. Pages must be usable on a phone at 375 px: tables collapse to cards.

## Pages

### `/inbox`: home, the daily triage
- Lists open jobs with `triage = new` and `applied = false`, newest first, **grouped by company**. Company header: name, interest badge, size, and a link to the company page.
- Job row: title (opens the job URL in a new tab), location, workplace badge, salary, score badge (color by threshold) with `score_detail.summary` in a tooltip, `filter = review` flag ("check location"), and "first seen 2 h ago".
- Actions per row: **Apply**, **Later**, **Skip**, plus "Open". **Apply** creates an `applications` row (`status = draft`, `applied_on = today`, company, position, job_link, `job_id`) and opens the application drawer to finish the details. It also sets `jobs.triage = apply` and `applied = true`. Undo closes the drawer and deletes the draft.
- Keyboard: `j`/`k` to move, `a` apply, `l` later, `s` skip, `o` open. Optimistic UI with `useOptimistic`; undo toast for 5 s.
- Filters (in the URL search params): min score, workplace, interest, "include review", company search.
- Empty state: "Inbox zero. Next scan at 07:23" (computed from the cron) and a Run scan button.

### `/jobs`: everything
A TanStack table over all jobs. Columns: company, title, location, workplace, score, triage, state, first seen, last seen. Filters: state (open/closed/all), triage, score range, company, source, text search on title. Pagination and sorting happen server-side (search params → repo query). Bulk actions: set triage. Row click → a side sheet with details (description text, score detail, history timestamps, links, notes editor) and **Apply** / **Open application**.

### `/companies` and `/companies/[id]`
- List: name, size, interest, career page host, source status chip(s), open matching jobs count, applications count. Inline-edit interest and size. **Add company** dialog: name, career URL, LinkedIn, size, interest → creates the company and its source → runs **detection inline** (static fetch; ≤ 15 s) → shows the result ("Ashby board `elevenlabs` found, 23 jobs") with Save or "Paste config" buttons ("Set up with AI" from M6).
- Detail page: editable fields (contacts, personal letter as a textarea), sources with status and actions, open jobs, closed jobs (collapsed), applications.
- Archive (soft delete) instead of delete.

### `/sources` and `/sources/[id]`: health board
- Board grouped by status: broken → suspect → unconfigured → manual → ok. Each card: owner, adapter badge, last run, last count, last error, and actions.
- Actions:
  - **Detect** (inline, static) → shows the proposal → Save
  - **Test**: runs the current config. Inline for `json`/`html`/ATS adapters; `browser` → worker task. Shows a preview table of the first 20 jobs, the count and the validation result.
  - **Paste config** (M3): a dialog with an adapter select and a JSON textarea that accepts an envelope (`adapters.md → External config import`) or a bare config. *Validate & preview* → `POST /api/sources/:id/config?mode=validate` → `proposeConfig` → schema/safety errors with paths, a validation summary, the count and a preview table of the first 20 jobs → **Save** (`config_origin = external`). For `browser` configs the button reads *Test in worker & save*: it starts a `test_source` task with `saveOnPass: true` and shows `<TaskStatus>`.
  - **Set up with AI** / **Repair with AI** (M6, deferred) → worker task (`ai_setup` / `ai_repair`). When it finishes, the task result shows the proposed config, preview and validation, with **Approve** (saves with `config_origin = ai`) or **Discard**.
  - **Enable/Disable**, **Mark manual** (with a reason).
- Board extras: a "Copy for config tool" button on unconfigured/broken cards that copies `{ sourceId, ownerName, url, lastError }` as JSON, to hand to the external config app.
- Detail page: a config editor (the same component as Paste config, prefilled with the current config), a health history sparkline (last 30 `run_source_results`), recent jobs from this source, and `config_origin` + `notes` shown next to the adapter badge.

### `/applications`
- Two views (tabs, `?view=board`): **Table** (all columns, sorted client-side, `?sort=&dir=`) and **Board** (kanban by `status`; drag and drop with dnd-kit updates the status optimistically; card = company, position, applied date, follow-up flag; each card's "Move to" menu is the keyboard and no-drag path). Both share the filters in the URL: status (multi), needs follow-up, company, applied date range, text search.
- One drawer editor for every field (`components/applications/application-drawer.tsx`, a context mounted in the `(app)` layout), including the stage dates and `extra` shown as a read-only key/value list. It's opened from Applications, Inbox Apply, the Jobs side sheet and the Company page ("Add" there prefills the company).
- **Add application** (manual, for jobs found elsewhere): the company field autocompletes over all companies and can create one (`POST /api/companies`, so it also gets a `manual` source) or keep a plain name without a company record.
- "Needs follow-up" quick filter, and a badge count in the sidebar.

### `/runs` and `/runs/[id]`
- List: started, trigger, duration, status, sources ok/failed, new/new matching/closed, LLM tokens.
- Detail: a per-source results table (from `run_source_results`), errors, and a link to the GitHub Actions run if `task_id` → `gh_run_url`.

### `/settings`
- **Filters** (`settings.profile`): a form for the include/exclude title regexes, location accept/reject/restricted, allowed cities, search terms, skip-interest list, scoring toggle and threshold, max calls, **send the daily digest** (`notify.enabled`) and notify-when-empty. Lists are textareas, one item per line; each regex line is checked as you type (`RegexSource`, with the line number), the whole profile with `ProfileSchema` before Save, and the server's 400 issues are mapped back onto the fields. Fields the form doesn't show (`fetch`, `interestOrder`, `timezone`) are kept. A **"Try it"** box: a title, a location and a workplace (detected like the scan does, or chosen) → the `filterJob()` result and readable reasons, live against the unsaved form (pure functions from `core`, run client-side). A changed filter applies to jobs the next scan sees for the first time; stored jobs aren't re-filtered.
- **Candidate profile** (`settings.candidate`): a markdown textarea.
- **Telegram**: "Send test message" button (sent by the web app itself, so Netlify needs `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`).
- **Data**: "Export jobs CSV" and "Export applications CSV" (route handlers streaming CSV).

## Worker tasks from the UI (`lib/server/tasks.ts` → `startTask`, via `POST /api/tasks`)
```
startTask(type, payload):
  requireUser()
  if a task of the same type+payload is queued/running → return it (no duplicates)
  insert worker_tasks(status=queued)
  POST https://api.github.com/repos/{GITHUB_REPO}/actions/workflows/task.yml/dispatches
       { ref: "main", inputs: { task_id } }    with GITHUB_DISPATCH_TOKEN
  on GitHub error → mark task failed with the error, surface a toast
  return task
```
- `<TaskStatus taskId>` client component: polls `GET /api/tasks/:id` (TanStack Query `refetchInterval`) every 3 s while the status is `queued` or `running`. It shows the status, an elapsed timer, the last 20 log lines (monospace, auto-scroll) and a link to the GitHub run, then invalidates the affected queries when done.
- "Run scan" in the top bar = `startTask("scan", {})`. The run chip shows "running…" while active.
- Expect 20–60 s of GitHub runner startup. Say so in the UI ("Starting worker… usually under a minute").

## Inline operations (no worker)
Detection, testing and config import (`proposeConfig`) of `json`, `html` and ATS adapters run inside route handlers (`/api/sources/:id/detect|test|config`, `/api/config/*`) within a budget: `INLINE_TIMEOUT_MS` (default 9 s, because Netlify's synchronous functions stop at 10 s; up to 25 s if the site's function timeout is raised). When it runs out the route answers `{ timedOut: true }` and the UI offers **Run in worker** (a `detect` / `test_source` task). Route segments also set `maxDuration = 30` for hosts that read it. They use `packages/adapters` (no Playwright import, enforced by the lint rule). Results are returned, never saved, until the user confirms.

## UX details
- Every date is shown in `Europe/Kyiv` as a relative time with the absolute time in a tooltip.
- Score badge: ≥ 75 green, 60–74 amber, < 60 gray, none = "–".
- Toasts for every action. Destructive actions (archive, discard proposal) ask for confirmation.
- Empty, loading (Suspense skeletons) and error (`error.tsx`) states for every page.

## Out of scope for the MVP UI
Multi-user, mobile app, real-time push to the browser, rich-text notes, file uploads (CVs and letters).
