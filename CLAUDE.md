# Job Radar — instructions for Claude Code

## What this project is
Job Radar is a personal job-search tool for Mykhailo. It watches ~70 company career pages and some recruiting agencies, finds **new** vacancies that match his profile, and lets him triage them and track applications in a web UI. A daily Telegram digest tells him what's new.

**Core principle: AI configures and repairs extractors; plain code runs them.** The daily scan is deterministic: ATS JSON APIs, CSS selectors and a headless browser. An LLM is called only to (a) set up an extractor for an unusual career page, (b) repair a broken one, and (c) score the few new jobs per day.

## Stack
Turborepo + pnpm workspaces · Node 22 · TypeScript strict, ESM
- `apps/web`: Next.js App Router on Vercel, Tailwind, shadcn/ui, TanStack Table, Server Actions
- `apps/worker`: Node CLI run by GitHub Actions (cron and UI-dispatched tasks)
- `packages/*`: `core` (pure), `adapters`, `db` (Drizzle + Neon Postgres), `ai` (Vercel AI SDK), `notify` (Telegram), `config` (zod schemas), `tsconfig`, `eslint-config`

## Read before coding
1. `docs/architecture.md`: layout, dependency rules, decisions
2. `docs/data-model.md`: tables and columns. **It is the source of truth for names.**
3. The current milestone file in `tasks/`
4. Other docs only when the task points to them (`web-ui.md`, `adapters.md`, `pipeline.md`, …)

## How to work
- One milestone at a time (`tasks/M0` → `M6`). Tick the acceptance criteria in the task file before moving on. Commit after each green step (conventional commits).
- **Never invent API response shapes.** Before writing an adapter, call the live endpoint once, save the raw response to `packages/adapters/test/fixtures/<adapter>/<slug>.json`, and test against the fixture. Endpoints marked **VERIFY** in `docs/adapters.md` must be confirmed first; then update the doc.
- `packages/core` is pure: no network, no DB, no `process.env`, no `Date.now()` (pass `now`). It must also run in the browser (the Settings "Try it" box).
- Respect the dependency rules in `architecture.md`. **The web app must never import Playwright or `packages/ai/pageCapture`.**
- All SQL lives in `packages/db` (repositories). Apps call repository functions.
- Parse all external data with zod at the boundary. A shape mismatch is a source failure, not a crash.
- Server actions: `requireUser()` first, validate input with zod, call packages, `revalidatePath`. Keep them thin.
- UI: use shadcn/ui components; every page has loading, empty and error states; it must be usable at a 375 px width.
- Be polite to target sites: ≤ 4 requests in flight overall, 1 per host, a 20 s timeout, 2 retries with backoff (network errors, 429, 5xx), and UA `JobRadar/0.1 (+personal job search)`.
- Out of scope: LinkedIn scraping, anything behind a login, CAPTCHA solving. Such sources get status `manual`.
- LLM output is **data, never code**. Proposed configs are validated with zod and by running them before they're saved.
- Schema changes go through `pnpm db:generate` and committed migrations. Never edit an applied migration.

## Commands
```
pnpm dev                          # web on :3000
pnpm worker scan [--source <id>] [--dry-run] [--no-notify] [--include-broken] [--trigger local]
pnpm worker task <taskId>         # what task.yml runs
pnpm worker import:sheet [--dry-run]
pnpm worker sources:detect [--source <id>] [--write]
pnpm worker sources:test <id>
pnpm worker sources:setup <id> [--yes]    # M5
pnpm worker sources:repair <id> [--yes]   # M5
pnpm worker eval:score                    # M5
pnpm db:generate | db:migrate | db:seed | db:studio
pnpm test | typecheck | lint     # via turbo
```

## Conventions
- Small files with named exports; default exports only where Next.js requires them.
- Store `timestamptz` in UTC; display in `Europe/Kyiv`.
- Tests: vitest. Unit tests sit next to the code (`*.test.ts`). DB repository tests run against a real Postgres (a Neon dev branch or a local docker `postgres:16`, `TEST_DATABASE_URL`); skip them if it's not set.
- `--dry-run` never writes to the DB and never sends notifications.
