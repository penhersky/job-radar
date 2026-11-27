# M3: Web UI v1 (auth, inbox, jobs, companies, sources, runs, "Run scan")

Goal: daily triage moves from Telegram and the DB into the web app, and scans can be started from the UI.

Needs: a Google OAuth client, `ALLOWED_EMAILS`, the Vercel project, `GITHUB_DISPATCH_TOKEN` + `GITHUB_REPO`.
Read: `docs/web-ui.md` (Auth, Layout, Inbox, Jobs, Companies, Sources minus the AI actions, Runs, Worker tasks, Inline operations), `docs/ops.md → task.yml`.

## Steps
- [ ] Auth: pick the current recommended library for the App Router (check its docs), Google provider, `ALLOWED_EMAILS` check, middleware, `requireUser()`. Add the auth tables to the schema with a migration.
- [ ] Layout: sidebar, top bar with the last-run chip and the **Run scan** button, theme toggle, mobile drawer.
- [ ] `/inbox` with grouping, filters in search params, the Apply/Later/Skip actions (optimistic, undo toast) and keyboard shortcuts. For now, Apply creates an `applications` row (`status = draft`) and shows a toast linking to it; the drawer editor comes in M6.
- [ ] `/jobs` table (server-side filtering, sorting, pagination) + the detail side sheet with a notes editor.
- [ ] `/companies` list, the Add company dialog with **inline detection**, the detail page with editable fields, archive.
- [ ] `/sources` board + detail: Detect (inline), Test (inline for non-browser adapters), enable/disable, mark manual, and a JSON config editor with zod validation.
- [ ] `worker_tasks` repository, the `startTask` server action, `/api/tasks/[id]`, and the `<TaskStatus>` component. `.github/workflows/task.yml` and `pnpm worker task <id>` (implement the `scan`, `detect` and `test_source` task types).
- [ ] `/runs` list + detail.
- [ ] Deploy to Vercel. `ci.yml` runs migrations on main.

## Acceptance
- [ ] Only allowed emails can sign in; every page and action rejects anonymous access (test one action with no session).
- [ ] Triage 20 jobs with the keyboard alone in under a minute; the state persists after a refresh.
- [ ] Adding a company with an Ashby career URL detects it and shows a job count within 15 s.
- [ ] **Run scan** → the task log streams in the UI, the run appears in `/runs`, and new jobs appear in the inbox.
- [ ] Lighthouse accessibility ≥ 90 on /inbox, and it's usable at 375 px.
