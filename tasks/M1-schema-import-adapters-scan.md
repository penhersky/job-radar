# M1: Schema, sheet import, detection, first adapters, rule filter, scan

Goal: `pnpm worker scan --no-notify` fetches Ashby, Lever and Greenhouse sources, applies the rule filter, and stores only `pass`/`review` jobs in Postgres (D7 holds from the first scan). **Test with `--source` on 2–3 small companies first.**

Needs: the Google Sheet downloaded as `.xlsx` (File → Download → Microsoft Excel) at `data/sheet.xlsx` (gitignored). Docker for the test DB (`postgres:16` on :5433).
Read: `docs/data-model.md`, `docs/adapters.md` (detection, registry, ashby, lever, greenhouse), `docs/pipeline.md` steps 0–7 and 10, `docs/filtering-scoring.md` §1.

## Steps
- [ ] Drizzle schema for **all** tables and enums in `data-model.md` (no auth tables: Supabase Auth owns them). Every table `.enableRLS()`. Generate and apply the first migration. `pnpm db:seed` writes the `settings` defaults from `config/*.example.*`.
- [ ] Repositories: `companies`, `resources`, `sources`, `jobs` (incl. `applyDiff`), `applications`, `runs`, `runSourceResults`, `settings`. Integration tests when `TEST_DATABASE_URL` is set.
- [ ] **Inspect the real sheet first** (`sheet:inspect --file data/sheet.xlsx`): print the tab names and headers of all tabs, then update `data-model.md → Sheet import` (Resources headers, Applications interview columns) and the alias lists.
- [ ] `import:sheet --file <xlsx> [--dry-run]` (exceljs): Companies → Resources → sources → Applications, idempotent, with the report described in `data-model.md`.
- [ ] `detect.ts`: step 1 (URL patterns) and step 2 (HTML markers plus one level of links). Table tests using the URLs from the sheet. `sources:detect [--source] [--write]` prints `source | url | detected | config | note`.
- [ ] Adapters `ashby`, `lever`, `greenhouse`: record live fixtures first, then the fixture tests. `packages/adapters/src/registry.ts`. `sources:test <id>` prints the jobs without writing.
- [ ] `core`: `normalize.ts`, `health.ts`, `diff.ts`, `validateExtraction.ts`, with unit tests (reopen, closing after 2 missed runs, untrusted sources don't close anything).
- [ ] `core/filter.ts` (moved from M2), driven by `settings.profile.filters`, with the corrected order (restricted regions before accept). Table tests with ≥ 30 real title and location pairs from the fixtures, including: "Remote – US only", "Remote (US)", "Remote (EMEA)", "Remote, US or Europe", "Hybrid, Warsaw", "Founding Engineer", "Senior Software Engineer, Support", "Staff Full-Stack Engineer (Next.js…)", "Engineering Manager".
- [ ] `runScan.ts` steps 0–7, 10 and 12, with the advisory lock (worker DB client on `DATABASE_URL_SESSION`).

## Acceptance
- [ ] The import brings in all companies and applications; a second run reports 0 inserted. Spot-check 5 rows against the sheet (dates, links, status mapping).
- [ ] `sources:detect --write` configures **≥ 50%** of the companies that have a career URL. Print the rest (M4 / config-import material).
- [ ] `pnpm worker scan --source <ashby-company> --no-notify` inserts only `pass`/`review` jobs; a second run inserts 0 and updates `last_seen_at`.
- [ ] Filter tests pass, including "Remote (US)" → `review` and "Remote (EMEA)" → `pass`.
- [ ] With the anon key, `GET <SUPABASE_URL>/rest/v1/jobs` returns no rows (RLS, or the Data API is off).
- [ ] A job removed from the fixture is `closed` after 2 trusted runs (unit test).
- [ ] Two scans started at once → the second exits with "scan already running".
