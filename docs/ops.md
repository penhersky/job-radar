# Ops: infrastructure, secrets, scheduling, notifications

## Accounts and one-time setup
| Service | What | Notes |
|---|---|---|
| **Neon** | A Postgres project, then `DATABASE_URL` (pooled) | The free tier is enough. Use the pooled connection string for web and the same for the worker |
| **Vercel** | Import the repo, set Root Directory = `apps/web` (Vercel detects Turborepo), add env vars | Hobby plan |
| **Google Cloud** | (1) An OAuth client for sign-in (`AUTH_GOOGLE_ID`/`SECRET`, redirect `APP_URL/api/auth/callback/google`). (2) A service account with the Sheets API, used **only for the one-off import** | Share the sheet with the service account email (Viewer is enough) |
| **GitHub** | A private repo. A fine-grained PAT for the web app's dispatch: this repo only, **Actions: read & write** → `GITHUB_DISPATCH_TOKEN` | Used server-side only |
| **Telegram** | @BotFather → `/newbot` → token. Message the bot, then open `getUpdates` to read `chat.id` | |
| **LLM provider** | API key (M5) | |

Never commit secrets. `.gitignore` lists `.env*` (except `.env.example`) and `*-key.json`.

## Database
- Drizzle Kit: `pnpm db:generate` creates SQL migrations in `packages/db/migrations` (committed); `pnpm db:migrate` applies them.
- Migrations run **in CI on main** (a `migrate` job in `ci.yml`, before Vercel's deploy finishes) or by hand before deploying. Never call `migrate` from app startup.
- `pnpm db:seed` inserts the `settings` defaults if they're missing.
- Neon branches: optional, a `dev` branch for local work.

## GitHub Actions workflows
### `ci.yml`
On push and PR: install → `turbo run typecheck lint test`. On push to main: also `pnpm db:migrate` (secret `DATABASE_URL`).

### `scan.yml`: daily cron
- `schedule: cron "23 5 * * *"` (07:23 Kyiv in winter, 08:23 in summer) and `workflow_dispatch` (inputs: `source`, `dry_run`, `include_broken`) for runs from GitHub itself.
- Steps: checkout → pnpm setup → node 22 with cache → `pnpm install --frozen-lockfile` → cache `~/.cache/ms-playwright` → `pnpm --filter worker exec playwright install --with-deps chromium` → `pnpm worker scan --trigger cron`.
- `concurrency: { group: job-radar-scan, cancel-in-progress: false }`, `timeout-minutes: 20`.

### `task.yml`: UI-triggered tasks
- `workflow_dispatch` with input `task_id` (required).
- The same setup steps, then `pnpm worker task ${{ inputs.task_id }}`.
- `run-name: task ${{ inputs.task_id }}` so runs are identifiable.
- `concurrency: { group: job-radar-task-${{ inputs.task_id }} }`. Scan-type tasks also rely on the Postgres advisory lock.
- The worker writes `gh_run_url` into the task on start.

Secrets for both: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `LLM_API_KEY`, `APP_URL`. Vars: `LLM_PROVIDER`, `LLM_SCORE_MODEL`, `LLM_SETUP_MODEL`, `AUTO_REPAIR`. `SHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON_B64` are needed only for a local import.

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

+12 lower-scored · <a href="APP_URL/inbox">Open inbox</a> · <a href="APP_URL/sources?status=broken">Sources</a>
```
- Group by company, ordered by interest then best score. Escape all dynamic text. Chunk at ≤ 3,800 characters on company boundaries.
- `notifyWhenEmpty: false` → no message when there's nothing new and nothing broke.

## Manual runs
| Where | How |
|---|---|
| Web UI | Top bar **Run scan**; Sources → Test / AI setup / Repair |
| GitHub | Actions → scan → Run workflow |
| Terminal | `gh workflow run scan.yml -f source=elevenlabs` |
| Local | `pnpm worker scan --source elevenlabs --dry-run` |

## Backups
Neon keeps point-in-time history (the free tier has a short window). Add a weekly `pg_dump` artifact in GitHub Actions if you want more (backlog).
