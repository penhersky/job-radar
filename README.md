# Job Radar: spec pack (v2: Turborepo + Next.js + Postgres)

These are the specs for building Job Radar with Claude Code: a daily job-vacancy scanner with a web UI for triage, companies, sources and applications.

## How to use
1. Create an empty **private** repo, copy this folder in, and open it with Claude Code.
2. Create the accounts from `docs/ops.md` (Neon, Google OAuth and service account, GitHub PAT, Telegram). You can do this gradually; each milestone lists what it needs.
3. Ask Claude Code: *"Read CLAUDE.md and start tasks/M0-monorepo-scaffold.md."* Then M1, M2, and so on.
4. After M1, run `pnpm worker import:sheet` once to bring in your Companies, Resources and Applications.

## Layout
```
CLAUDE.md                   rules for Claude Code
docs/architecture.md        monorepo layout, components, decisions, dependency rules
docs/data-model.md          Postgres schema (Drizzle) + one-off sheet import mapping
docs/web-ui.md              pages, actions, auth, UI → worker tasks
docs/adapters.md            ATS detection and adapters (Ashby, Lever, Greenhouse, …)
docs/pipeline.md            scan run: fetch → diff → filter → score → write → notify
docs/filtering-scoring.md   rule filters + LLM relevance scoring
docs/ai-setup-repair.md     AI-generated extractor configs, validation, approval
docs/ops.md                 Neon, Vercel, GitHub Actions, Telegram, secrets
docs/backlog.md             after the MVP
tasks/M0..M6                milestones with acceptance criteria
config/*.example.*          seed values for settings (filters, candidate profile)
.env.example
```

## Milestones
| | Milestone | You get |
|---|---|---|
| M0 | Monorepo scaffold | turbo, packages, Next.js shell, worker CLI, DB connection, CI |
| M1 | Schema, sheet import, detection, first adapters, scan | Jobs in the DB from Ashby, Lever and Greenhouse companies |
| M2 | Filters, Telegram digest, daily cron | **Usable**: a daily digest on your phone |
| M3 | Web UI v1 | Login, Inbox triage, Jobs, Companies, Sources, Runs, Run scan button |
| M4 | More adapters + source health | Most companies covered without AI |
| M5 | AI setup/repair + scoring | Long-tail pages covered, jobs ranked |
| M6 | Applications + Settings UI | Kanban pipeline, Apply flow, filter editor, CSV export |
