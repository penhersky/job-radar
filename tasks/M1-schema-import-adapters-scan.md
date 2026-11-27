# M1: Schema, sheet import, detection, first adapters, rule filter, scan

Goal: `pnpm worker scan --no-notify` fetches Ashby, Lever and Greenhouse sources, applies the rule filter, and stores only `pass`/`review` jobs in Postgres (D7 holds from the first scan). **Test with `--source` on 2–3 small companies first.**

Needs: the Google Sheet downloaded as `.xlsx` (File → Download → Microsoft Excel) at `data/sheet.xlsx` (gitignored). Docker for the test DB (`pnpm db:test:up`: `postgres:16` on :5433).
Read: `docs/data-model.md`, `docs/adapters.md` (detection, registry, ashby, lever, greenhouse), `docs/pipeline.md` steps 0–7 and 10, `docs/filtering-scoring.md` §1.

## Steps
- [x] Drizzle schema for **all** tables and enums in `data-model.md` (no auth tables: Supabase Auth owns them). Every table `.enableRLS()`. Generate and apply the first migration (`0000_init`, applied to Supabase). `pnpm db:seed` writes the `settings` defaults from `config/*.example.*` (seeded on Supabase).
- [x] Repositories: `companies`, `resources`, `sources`, `jobs` (insert / seen / missing / close / reopen), `applications`, `runs`, `runSourceResults`, `settings`, `locks`. Integration tests when `TEST_DATABASE_URL` is set (`@job-radar/db/testing` makes a fresh migrated DB per file; CI has a postgres service).
- [ ] **Inspect the real sheet first** (`sheet:inspect --file data/sheet.xlsx`): print the tab names and headers of all tabs, then update `data-model.md → Sheet import` (Resources headers, Applications interview columns) and the alias lists in `apps/worker/src/import/fields.ts`. **Waiting on the .xlsx.**
- [x] `import:sheet --file <xlsx> [--dry-run]` (exceljs): Companies → Resources → sources → Applications in one transaction (dry run = rolled back), idempotent, with the report. Tested on a generated workbook (hyperlinks, date cells, checkboxes, header typos).
- [x] `detect.ts`: step 1 (URL patterns for every ATS in the table) and step 2 (HTML markers plus one level of links), verify by running the adapter. Table tests (to be extended with the sheet's URLs). `sources:detect [--source] [--write]` prints `source | url | detected | config | verified | saved | note`.
- [x] Adapters `ashby`, `lever`, `greenhouse`: live fixtures recorded first (2 boards each), then fixture tests. `packages/adapters/src/registry.ts`. `sources:test <id>` prints the jobs with filter results without writing.
- [x] `core`: `normalize.ts`, `health.ts`, `diff.ts`, `validateExtraction.ts`, `slug.ts`, with unit tests (reopen, closing after 2 missed runs, untrusted sources don't close anything).
- [x] `core/filter.ts` (moved from M2), driven by `settings.profile.filters`, with the corrected order (restricted regions before accept). 38 table cases including every required one.
- [x] `runScan.ts` steps 0–7, 10 and 12, with the advisory lock (worker DB client on `DATABASE_URL_SESSION`).

## Acceptance
- [ ] The import brings in all companies and applications; a second run reports 0 inserted. Spot-check 5 rows against the sheet (dates, links, status mapping). **Waiting on the .xlsx** (idempotency proven in the integration test).
- [ ] `sources:detect --write` configures **≥ 50%** of the companies that have a career URL. Print the rest (M4 / config-import material). **Waiting on the import.**
- [ ] `pnpm worker scan --source <ashby-company> --no-notify` inserts only `pass`/`review` jobs; a second run inserts 0 and updates `last_seen_at`. Verified against live ElevenLabs/Spotify/Vercel boards on a local database; **repeat on Supabase after the import.**
- [x] Filter tests pass, including "Remote (US)" → `review` and "Remote (EMEA)" → `pass`.
- [ ] With the anon key, `GET <SUPABASE_URL>/rest/v1/jobs` returns no rows (RLS, or the Data API is off). **Needs `NEXT_PUBLIC_SUPABASE_URL` + anon key in `.env`.**
- [x] A job removed from the source is `closed` after 2 trusted runs (unit + integration test).
- [x] Two scans started at once → the second exits with "scan already running" (verified with two real CLI processes).
