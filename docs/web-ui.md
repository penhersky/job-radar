# Web UI (`apps/web`)

Next.js App Router (latest stable), React Server Components for reads, **Server Actions** for writes, Tailwind + shadcn/ui, TanStack Table for data tables, and zod-validated forms (react-hook-form + zodResolver). No client-side data library is needed. Use `router.refresh()` after actions; polling covers worker tasks.

## Auth (Supabase Auth)
- Google sign-in through Supabase Auth (`@supabase/ssr`), allowed only for emails in `ALLOWED_EMAILS` (comma-separated, compared lowercase). **Check the current `@supabase/ssr` Next.js guide at implementation time** (cookie handling API, and whether this Next.js version uses `middleware.ts` or `proxy.ts`).
- `/login` → `signInWithOAuth({ provider: "google", options: { redirectTo: APP_URL/auth/callback } })`.
- `app/auth/callback/route.ts` → `exchangeCodeForSession(code)` → if the email isn't allowed: `signOut()` and redirect to `/login?error=not-allowed`.
- `lib/supabase/server.ts` and `client.ts` create the clients; `lib/auth.ts` exports `requireUser()` (`supabase.auth.getUser()`, which revalidates with Supabase; never trust `getSession()` alone on the server) + the allowlist check. It throws/redirects for anonymous or disallowed users.
- The middleware/proxy refreshes the session cookie and redirects anonymous users to `/login`, for everything except `/login`, `/auth/callback`, `/api/health` and the token-protected `/api/config/*` and `/api/sources/*/config`.
- Every server action starts with `await requireUser()`. supabase-js is used **only** for auth; data goes through `packages/db`.

## Layout
A left sidebar (Inbox · Jobs · Companies · Sources · Applications · Runs · Settings), and a top bar with the **last run status chip** (time, ok/partial/failed, new count) and a **"Run scan"** button. Light and dark themes come from shadcn defaults. Pages must be usable on a phone at 375 px: tables collapse to cards.

## Pages

### `/inbox`: home, the daily triage
- Lists open jobs with `triage = new` and `applied = false`, newest first, **grouped by company**. Company header: name, interest badge, size, and a link to the company page.
- Job row: title (opens the job URL in a new tab), location, workplace badge, salary, score badge (color by threshold) with `score_detail.summary` in a tooltip, `filter = review` flag ("check location"), and "first seen 2 h ago".
- Actions per row: **Apply**, **Later**, **Skip**, plus "Open". **Apply** creates an `applications` row (`status = draft`, `applied_on = today`, company, position, job_link, `job_id`) and opens the application drawer to finish the details. It also sets `jobs.triage = apply` and `applied = true`.
- Keyboard: `j`/`k` to move, `a` apply, `l` later, `s` skip, `o` open. Optimistic UI with `useOptimistic`; undo toast for 5 s.
- Filters (in the URL search params): min score, workplace, interest, "include review", company search.
- Empty state: "Inbox zero. Next scan at 07:23" (computed from the cron) and a Run scan button.

### `/jobs`: everything
A TanStack table over all jobs. Columns: company, title, location, workplace, score, triage, state, first seen, last seen. Filters: state (open/closed/all), triage, score range, company, source, text search on title. Pagination and sorting happen server-side (search params → repo query). Bulk actions: set triage. Row click → a side sheet with details (description text, score detail, history timestamps, links, notes editor).

### `/companies` and `/companies/[id]`
- List: name, size, interest, career page host, source status chip(s), open matching jobs count, applications count. Inline-edit interest and size. **Add company** dialog: name, career URL, LinkedIn, size, interest → creates the company and its source → runs **detection inline** (static fetch; ≤ 15 s) → shows the result ("Ashby board `elevenlabs` found, 23 jobs") with Save or "Paste config" buttons ("Set up with AI" from M6).
- Detail page: editable fields (contacts, personal letter as a textarea), sources with status and actions, open jobs, closed jobs (collapsed), applications.
- Archive (soft delete) instead of delete.

### `/sources` and `/sources/[id]`: health board
- Board grouped by status: broken → suspect → unconfigured → manual → ok. Each card: owner, adapter badge, last run, last count, last error, and actions.
- Actions:
  - **Detect** (inline, static) → shows the proposal → Save
  - **Test**: runs the current config. Inline for `json`/`html`/ATS adapters; `browser` → worker task. Shows a preview table of the first 20 jobs, the count and the validation result.
  - **Paste config** (M3): a dialog with an adapter select and a JSON textarea that accepts an envelope (`adapters.md → External config import`) or a bare config. *Validate & preview* → server action → `proposeConfig` → schema/safety errors with paths, a validation summary, the count and a preview table of the first 20 jobs → **Save** (`config_origin = external`). For `browser` configs the button reads *Test in worker & save*: it starts a `test_source` task with `saveOnPass: true` and shows `<TaskStatus>`.
  - **Set up with AI** / **Repair with AI** (M6, deferred) → worker task (`ai_setup` / `ai_repair`). When it finishes, the task result shows the proposed config, preview and validation, with **Approve** (saves with `config_origin = ai`) or **Discard**.
  - **Enable/Disable**, **Mark manual** (with a reason).
- Board extras: a "Copy for config tool" button on unconfigured/broken cards that copies `{ sourceId, ownerName, url, lastError }` as JSON, to hand to the external config app.
- Detail page: a config editor (the same component as Paste config, prefilled with the current config), a health history sparkline (last 30 `run_source_results`), recent jobs from this source, and `config_origin` + `notes` shown next to the adapter badge.

### `/applications`
- Two views (tabs): **Table** (all columns, sortable, filters by status, need follow-up, company, date range) and **Board** (kanban by `status`; drag and drop with dnd-kit updates the status; card = company, position, applied date, follow-up flag).
- Drawer editor for every field, including the stage dates and `extra` shown as a read-only key/value list.
- "Needs follow-up" quick filter, and a badge count in the sidebar.

### `/runs` and `/runs/[id]`
- List: started, trigger, duration, status, sources ok/failed, new/new matching/closed, LLM tokens.
- Detail: a per-source results table (from `run_source_results`), errors, and a link to the GitHub Actions run if `task_id` → `gh_run_url`.

### `/settings`
- **Filters** (`settings.profile`): a form for the include/exclude title regexes, location accept/reject/restricted, allowed cities, search terms, skip-interest list, scoring toggle and threshold, max calls, notify-when-empty. Validate each regex (try `new RegExp`). A **"Try it"** box: paste a title and a location → shows the `filter()` result and the reasons, live (pure function from `core`, runs client-side).
- **Candidate profile** (`settings.candidate`): a markdown textarea.
- **Telegram**: "Send test message" button.
- **Data**: "Export jobs CSV" and "Export applications CSV" (route handlers streaming CSV).

## Worker tasks from the UI (`lib/actions/tasks.ts`)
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
- `<TaskStatus taskId>` client component: polls a lightweight server action or route `GET /api/tasks/[id]` every 3 s while the status is `queued` or `running`. It shows the status, an elapsed timer, the last 20 log lines (monospace, auto-scroll) and a link to the GitHub run, then calls `router.refresh()` when done.
- "Run scan" in the top bar = `startTask("scan", {})`. The run chip shows "running…" while active.
- Expect 20–60 s of GitHub runner startup. Say so in the UI ("Starting worker… usually under a minute").

## Inline operations (no worker)
Detection, testing and config import (`proposeConfig`) of `json`, `html` and ATS adapters run inside server actions or the `/api/config/*` route handlers with `export const maxDuration = 30` on the route segment. They use `packages/adapters` (no Playwright import, enforced by the lint rule). Results are returned, never saved, until the user confirms.

## UX details
- Every date is shown in `Europe/Kyiv` as a relative time with the absolute time in a tooltip.
- Score badge: ≥ 75 green, 60–74 amber, < 60 gray, none = "–".
- Toasts for every action. Destructive actions (archive, discard proposal) ask for confirmation.
- Empty, loading (Suspense skeletons) and error (`error.tsx`) states for every page.

## Out of scope for the MVP UI
Multi-user, mobile app, real-time push to the browser, rich-text notes, file uploads (CVs and letters).
