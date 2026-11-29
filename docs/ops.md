# Ops: infrastructure, secrets, scheduling, notifications

## Accounts and one-time setup
| Service | What | Notes |
|---|---|---|
| **Supabase** | A project (pick an EU region, e.g. Frankfurt). Copy two connection strings (Connect → ORMs / connection string): **transaction pooler** (port 6543) → `DATABASE_URL`, **session pooler** (port 5432 on the `pooler.supabase.com` host) → `DATABASE_URL_SESSION`. Copy the project URL and anon (publishable) key → `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`) | Free tier is enough. See "Supabase" below |
| **Netlify** | The site builds `apps/web` (Next.js runtime). Add the web env vars below. Optionally raise the synchronous function timeout (Site configuration → Functions) and `INLINE_TIMEOUT_MS` with it | Free tier |
| **Google Cloud** | (1) An OAuth client for sign-in; its client id/secret go into **Supabase → Authentication → Providers → Google** (not our env). Authorized redirect URI = `https://<project-ref>.supabase.co/auth/v1/callback` | The one-off sheet import uses a downloaded `.xlsx`, so no service account is needed |
| **GitHub** | A private repo. A fine-grained PAT for the web app's dispatch: this repo only, **Actions: read & write** → `GITHUB_DISPATCH_TOKEN` | Used server-side only |
| **Telegram** | @BotFather → `/newbot` → token. Message the bot, then open `getUpdates` to read `chat.id` | |
| **LLM provider** | API key (M6, deferred) | |

Never commit secrets. `.gitignore` lists `.env*` (except `.env.example`) and `*-key.json`.

## Supabase
- **Connections.** Web (Netlify, serverless) → `DATABASE_URL` = transaction pooler (`…pooler.supabase.com:6543`); postgres.js needs `prepare: false` there. Worker, `db:migrate`, `db:seed`, `db:studio` → `DATABASE_URL_SESSION` = session pooler (`…pooler.supabase.com:5432`), which keeps one backend session per client, so `pg_try_advisory_lock` and multi-statement transactions behave. Don't use the direct `db.<ref>.supabase.co` host: it's IPv6-only and GitHub-hosted runners have no IPv6. Supabase's "ORMs" tab labels the session pooler `DIRECT_URL` (Prisma naming); here it's `DATABASE_URL_SESSION`. Prisma-only params such as `?pgbouncer=true` are stripped by `sanitizeDatabaseUrl` in `packages/db`.
- **Security.** Every table has RLS enabled with no policies (`.enableRLS()` in Drizzle), so the anon/authenticated keys can't touch our data. Also: Project Settings → Data API → remove `public` from exposed schemas (or disable the Data API). Our app connects as `postgres`, which bypasses RLS.
- **Auth.** Authentication → Providers → Google: enable, paste the Google client id/secret. Authentication → URL Configuration: Site URL = `APP_URL`; Redirect URLs = `APP_URL/auth/callback` and `http://localhost:3000/auth/callback`. Optionally disable email sign-ups. The allowlist (`ALLOWED_EMAILS`) is enforced by our app at the callback and in `requireUser()`; users not on it are signed out immediately.
- **Free tier pause.** Projects pause after ~7 days without activity. The daily cron scan counts as activity. If a project does pause, restore it from the dashboard.
- **Local dev.** Never against Supabase: the cloud project stays clean for real use. `pnpm db:dev:up` starts a local docker `postgres:16` (`docker-compose.dev.yml`, port 5434, data kept in a named volume); point `DATABASE_URL` and `DATABASE_URL_SESSION` in `.env` at `postgres://postgres:postgres@localhost:5434/jobradar_dev`, then `pnpm db:migrate` and `pnpm db:seed --file <sheet.xlsx>`. Repository tests use a second, throwaway one (`docker-compose.test.yml`, `TEST_DATABASE_URL`).

## Database
- Drizzle Kit: `pnpm db:generate` creates SQL migrations in `packages/db/migrations` (committed); `pnpm db:migrate` applies them (over `DATABASE_URL_SESSION`). Don't use Supabase CLI migrations.
- Migrations run **in CI on main** (a `migrate` job in `ci.yml`, before Netlify's deploy finishes) or by hand before deploying. Never call `migrate` from app startup.
- `pnpm db:seed` inserts the `settings` defaults if they're missing; `pnpm db:seed --file data/sheet.xlsx` also imports the Google Sheet export (companies, resources, sources, applications). Idempotent; `--dry-run` rolls back. Runs over `DATABASE_URL_SESSION`.

## GitHub Actions workflows
### `ci.yml`
On push and PR: install → `turbo run typecheck lint test`. On push to main: also `pnpm db:migrate` (secret `DATABASE_URL_SESSION`).

### `scan.yml`: daily cron
- `schedule: cron "23 5 * * *"` (07:23 Kyiv in winter, 08:23 in summer) and `workflow_dispatch` (inputs: `source`, `dry_run`, `include_broken`) for runs from GitHub itself.
- Steps: checkout → pnpm setup → node 22 with cache → `pnpm install --frozen-lockfile` → `pnpm worker scan --trigger cron` (`manual_gh` for a dispatch, plus `--source`, `--dry-run`, `--include-broken` from the inputs).
- Chromium (browser adapter): `scan.yml`, `task.yml` and the `browser-smoke` job in `ci.yml` use `.github/actions/setup-chromium`. It caches `~/.cache/ms-playwright` per `playwright-core` version and runs `pnpm --filter @job-radar/adapters exec playwright-core install --with-deps --only-shell chromium` on a miss (`install-deps chromium` on a hit, for the system libraries). The worker launches Chromium only when a browser source runs. Locally: the same command without `--with-deps` (Windows and macOS don't need it); `pnpm --filter @job-radar/adapters test:browser` runs the real-Chromium smoke test.
- A run with notify validates `TELEGRAM_*` and `APP_URL` before scanning; missing secrets fail the run immediately.
- `concurrency: { group: job-radar-scan, cancel-in-progress: false }`, `timeout-minutes: 20`.

### `task.yml`: UI-triggered tasks
- `workflow_dispatch` with input `task_id` (required).
- The same setup steps, then `pnpm worker task ${{ inputs.task_id }}`.
- `run-name: task ${{ inputs.task_id }}` so runs are identifiable.
- `concurrency: { group: job-radar-task-${{ inputs.task_id }} }`. Scan-type tasks also rely on the Postgres advisory lock.
- The worker writes `gh_run_url` into the task on start, mirrors its log lines into `worker_tasks.log` (at most one write a second) and sets `succeeded` / `failed` / `cancelled` with a `result`.
- Task types: `scan` (`runScan` with `trigger = ui`, linked through `runs.task_id`; a locked scan → `cancelled`), `detect` (saves a verified board), `test_source` (proposeConfig on the payload's config or the current one; `saveOnPass` saves it as `external`). Telegram secrets are optional here: without them a UI-started scan skips the digest.
- `GITHUB_DISPATCH_TOKEN`: a fine-grained PAT for this repo only with **Actions: read & write**. A failed dispatch marks the task `failed` with GitHub's message, shown as a toast.

Secrets for both: `DATABASE_URL_SESSION`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `APP_URL`; from M6 also `LLM_API_KEY`. Vars (M6): `LLM_PROVIDER`, `LLM_SCORE_MODEL`, `LLM_SETUP_MODEL`, `AUTO_REPAIR`.
Web host env (Netlify): `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`), `ALLOWED_EMAILS`, `CONFIG_API_TOKEN` (a long random string; leave unset to keep the config API off), `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `APP_URL`, optional `INLINE_TIMEOUT_MS` (default 9000; keep it under the function timeout). `APP_PASSKEY` is gone (M3 replaced it with Google sign-in); remove it from the site.

Cost: a daily scan of 2–5 minutes plus a few tasks is roughly 100–250 Actions minutes a month, within the free quota for private repos.

## Telegram digest (`packages/notify`)
Sending: `POST https://api.telegram.org/bot<TOKEN>/sendMessage` with `{chat_id, text, parse_mode:"HTML", disable_web_page_preview:true}`. Retry on 429 using `parameters.retry_after`.
```
<b>Job Radar · 27 Nov</b>
6 new matches · 2 to check · 1 source broken

<b>ElevenLabs</b> · Interst · X-Large
• <a href="…">Full-Stack Engineer (Frontend Leaning)</a> — Remote, Europe · 86
<b>Supabase</b> · Can be · Medium
• <a href="…">Software Engineer – AI Tooling</a> — Remote · 78

<b>Check location</b>
• Railway — <a href="…">Senior Software Engineer</a> — Remote (US)

<b>Needs attention</b>
• Truckerpath — broken (http 403)
• Weekly: 7 unconfigured · 11 manual sources — <a href="APP_URL/sources#s-unconfigured">review</a>   (Mondays only)

+12 lower-scored · <a href="APP_URL/inbox">Open inbox</a> · <a href="APP_URL/sources?status=broken">Sources</a>
```
- Group by company, ordered by interest then best score. Escape all dynamic text. Chunk at ≤ 3,800 characters on company boundaries.
- `notifyWhenEmpty: false` → no message when there's nothing new and nothing broke.
- "Needs attention" = sources that turned `broken` in this run, plus on Mondays (Kyiv time) the counts of enabled `unconfigured` and `manual` sources. The Monday line alone doesn't trigger a message.
- Check the secrets with `pnpm worker telegram:test`; see what the next digest would contain with `pnpm worker digest:preview` (read-only).
- A failed scan sends a short alert (`<b>Job Radar · scan failed</b>`, the error with credentials redacted, the GitHub run link).

## Manual runs
| Where | How |
|---|---|
| Web UI | Top bar **Run scan**; Sources → Test / Paste config (AI setup / Repair in M6) |
| GitHub | Actions → scan → Run workflow |
| Terminal | `gh workflow run scan.yml -f source=elevenlabs` |
| Local | `pnpm worker scan --source elevenlabs --dry-run` (prints the digest preview) |

## Backups
The Supabase free tier gives you no backups to restore or download, so a weekly `pg_dump` artifact in GitHub Actions (over `DATABASE_URL_SESSION`) is worth adding soon after M2 (backlog).
