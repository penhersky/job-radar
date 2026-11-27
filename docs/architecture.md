# Architecture

## Goals (MVP)
- Once a day, plus whenever started from the UI, detect **new** vacancies at ~70 companies and a few recruiting agencies.
- Show only relevant ones: a rule filter first, then optional LLM scoring.
- A **Next.js web UI** to triage jobs, manage companies and sources, track applications, and start scans or AI setup.
- **Postgres** is the single source of truth. The existing Google Sheet is imported **once** (Companies, Resources, Applications).
- Near-zero running cost: Vercel Hobby, Neon free tier, GitHub Actions, Telegram, and a few cents of LLM calls a day.

## Non-goals (MVP)
- Real-time monitoring. Daily runs plus "Run now" are enough.
- LinkedIn, pages behind a login, big job boards (Wellfound, Jobgether, Work at a Startup).
- Two-way Google Sheet sync. Only a one-off import (CSV export is in the backlog).
- Multiple users. The app has one user; auth is an allowlist.

## Decisions
| # | Decision | Why |
|---|----------|-----|
| D1 | Postgres (Neon) + Drizzle ORM as the single store | Fast UI, real relations, history; the sheet becomes a one-off import |
| D2 | Turborepo + pnpm workspaces | Web and worker share core, adapters, db and ai packages |
| D3 | Two apps: `web` (Next.js on Vercel) and `worker` (Node CLI on GitHub Actions) | Playwright and long runs don't fit serverless; the UI stays light |
| D4 | The UI starts heavy work through **`worker_tasks` + GitHub `workflow_dispatch`** | No queue infrastructure; the task row is both queue item and progress log |
| D5 | Deterministic adapters; AI only for setup, repair and scoring | Cheap, repeatable, testable |
| D6 | ATS JSON APIs first, then HTML selectors, then a headless browser | Most of the list is on Ashby, Lever, Greenhouse, Workable, Rippling or Workday |
| D7 | Store only jobs that pass the rule filter | Keeps the DB small (Workday companies have thousands of jobs) |
| D8 | Telegram for the daily digest; the UI for triage | Push notification on the phone; work happens in the UI |
| D9 | Vercel AI SDK with a configurable provider | Can switch Anthropic, OpenAI or OpenRouter via env |
| D10 | Single-user auth: Google sign-in restricted to `ALLOWED_EMAILS` | The app is on a public URL; no user management needed |
| D11 | Filters and candidate profile are stored in the DB (`settings`), editable in the UI, seeded from `config/*.example.*` | Tune filters without a deploy |

## System overview
```mermaid
flowchart LR
  subgraph Vercel
    W[apps/web<br/>Next.js App Router<br/>Server Components + Server Actions]
  end
  subgraph GitHub Actions
    K[apps/worker<br/>scan · task · import]
  end
  DB[(Neon Postgres)]
  TG[Telegram]
  ATS[ATS APIs / career pages]
  LLM[LLM provider]
  GS[Google Sheet<br/>one-off import]

  W <--> DB
  W -- workflow_dispatch(task_id) --> K
  K <--> DB
  K --> ATS
  K --> LLM
  K --> TG
  W -- inline "Test source"<br/>(json/html adapters only) --> ATS
  GS -. import:sheet .-> K
```
- **Cron (daily):** worker `scan` → DB → Telegram digest.
- **UI "Run scan now", "AI setup", "Repair", "Test (browser)":** the server action inserts a `worker_tasks` row (`queued`) and calls the GitHub API `workflow_dispatch` with `task_id`. The worker runs `task <id>`, streams progress lines into `worker_tasks.log`, and sets `succeeded` or `failed` plus `result`. The UI polls every 3 s while a task is active.
- **UI "Test source" for non-browser adapters** runs inline in a server action (≤ 15 s) and shows a preview. Nothing is saved until the user clicks "Save".

## Monorepo layout
```
apps/
  web/                      # Next.js (App Router), Tailwind, shadcn/ui
    app/(auth)/login
    app/(app)/inbox         # new & untriaged jobs (home)
    app/(app)/jobs
    app/(app)/companies/[id]
    app/(app)/sources/[id]
    app/(app)/applications
    app/(app)/runs/[id]
    app/(app)/settings
    lib/actions/*.ts        # server actions (thin: validate → call packages)
    lib/auth.ts
  worker/                   # Node CLI (tsx in CI)
    src/cli.ts              # scan | task <id> | sources:* | import:sheet | eval:score
    src/runScan.ts          # pipeline orchestration
    src/runTask.ts          # dispatch worker_tasks by type
    src/importSheet.ts
packages/
  core/                     # PURE: types, normalize, diff, health, filter, digest model, validateExtraction
  adapters/                 # http client, browser pool, detect, ATS + generic adapters
  db/                       # drizzle schema, migrations, client, repositories (queries used by web & worker)
  ai/                       # llm factory, scorer, setup/repair, pageCapture
  notify/                   # telegram send + render digest
  config/                   # zod schemas: env (per app), Profile, Candidate; defaults
  tsconfig/                 # shared tsconfig bases
  eslint-config/            # shared flat config
```
**Dependency rules** (enforce with eslint `no-restricted-imports` or `dependency-cruiser`):
- `core` → no workspace deps.
- `adapters` → core, config. `ai` → core, adapters, config. `notify` → core, config. `db` → core, config.
- `apps/web` → db, core, config, adapters (inline test only), notify (test message). **Never** `ai/pageCapture` or Playwright.
- `apps/worker` → everything.
- Packages are internal TS packages (`"exports": "./src/index.ts"`); no build step. The web app uses `transpilePackages`.

## Turborepo tasks
`turbo.json`: `dev`, `build` (`dependsOn: ["^build"]`, outputs `.next/**`), `typecheck`, `lint`, `test`, `db:generate`, `db:migrate` (no cache). Root scripts: `pnpm dev` (web), `pnpm worker <cmd>`, `pnpm db:migrate`, `pnpm test`.

## A scan run (worker)
Details are in `pipeline.md`.
1. Load env and settings (from the DB) and insert a `runs` row (`running`).
2. Run detection for sources that are `unconfigured`.
3. Load runnable sources, the open jobs index and application links.
4. Fetch in parallel (with limits). Normalize, evaluate source health, diff against stored jobs.
5. Rule filter → LLM scoring (capped) → applied matching.
6. Write in one transaction per stage: new jobs, job updates, source state, `run_source_results`.
7. Telegram digest of open matching jobs not yet notified → set `notified_at`.
8. Finish the run row.

## Configuration
- `apps/web` env: `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `ALLOWED_EMAILS`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPO`, `TELEGRAM_*` (for the test message only), `APP_URL`.
- `apps/worker` env: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_SCORE_MODEL`, `LLM_SETUP_MODEL`, `AUTO_REPAIR`, `APP_URL` (links in the digest), and for the import only: `SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON_B64`.
- Each app validates its own env with a zod schema from `packages/config`.

## Expected scale and cost
- About 80 sources, mostly one JSON call each. A scan takes 1–4 minutes.
- About 5–30 new matching jobs a day, meaning 5–30 scoring calls of roughly 2–4k tokens.
- The DB stays well under 100 MB for years at this volume (Neon free tier is fine).
