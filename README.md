# Job Radar: spec pack (v3: Turborepo + Next.js + Supabase; in-app AI deferred)

These are the specs for building Job Radar with Claude Code: a daily job-vacancy scanner with a web UI for triage, companies, sources and applications.

## How to use
1. Create an empty **private** repo, copy this folder in, and open it with Claude Code.
2. Create the accounts from `docs/ops.md` (Supabase, Google OAuth client, GitHub PAT, Telegram). You can do this gradually; each milestone lists what it needs.
3. Ask Claude Code: *"Read CLAUDE.md and start tasks/M0-monorepo-scaffold.md."* Then M1, M2, and so on.
4. After M1, download the Google Sheet as `.xlsx` to `data/sheet.xlsx` and run `pnpm db:seed --file data/sheet.xlsx` to seed the settings and bring in your Companies, Resources and Applications (safe to re-run).

## Layout
```
CLAUDE.md                   rules for Claude Code
docs/architecture.md        monorepo layout, components, decisions, dependency rules
docs/data-model.md          Postgres schema (Drizzle) + one-off sheet import mapping
docs/web-ui.md              pages, actions, auth, UI → worker tasks
docs/adapters.md            ATS detection and adapters (Ashby, Lever, Greenhouse, …)
docs/pipeline.md            scan run: fetch → diff → filter → score → write → notify
docs/filtering-scoring.md   rule filters + LLM relevance scoring
docs/ai-setup-repair.md     M6 (deferred): in-app AI configs; validateExtraction (used now)
docs/ops.md                 Supabase, Netlify, GitHub Actions, Telegram, secrets
docs/backlog.md             after the MVP
tasks/M0..M6                milestones with acceptance criteria
config/*.example.*          seed values for settings (filters, candidate profile)
.env.example
```

## Milestones
| | Milestone | You get |
|---|---|---|
| M0 | Monorepo scaffold | turbo, packages, Next.js shell, worker CLI, Supabase connection, CI |
| M1 | Schema, sheet import, detection, first adapters, rule filter, scan | Filtered jobs in the DB from Ashby, Lever and Greenhouse companies |
| M2 | Applied matching, Telegram digest, daily cron | **Usable**: a daily digest on your phone |
| M3 | Web UI v1 + config import | Login, Inbox triage, Jobs, Companies, Sources, Runs, Run scan; paste/API import of externally generated configs |
| M4 | More adapters + generic adapters + source health | Most companies covered; long-tail pages via imported json/html/browser configs |
| M5 | Applications + Settings UI | Kanban pipeline, Apply flow, filter editor, CSV export |
| M6 | In-app AI setup/repair + scoring (deferred) | Configs generated in-app, jobs ranked |
