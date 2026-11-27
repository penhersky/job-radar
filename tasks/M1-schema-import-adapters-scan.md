# M1: Schema, sheet import, detection, first adapters, scan

Goal: `pnpm worker scan --no-notify` fetches Ashby, Lever and Greenhouse sources and stores jobs in Postgres. No filtering yet (every job counts as `pass`), so **test with `--source` on 2–3 small companies first.**

Needs: a Google service account with read access to the sheet (`SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON_B64`), used locally only.
Read: `docs/data-model.md`, `docs/adapters.md` (detection, ashby, lever, greenhouse), `docs/pipeline.md` steps 0–6 and 10.

## Steps
- [ ] Drizzle schema for **all** tables and enums in `data-model.md` (auth tables can wait until M3). Generate and apply the first migration. `pnpm db:seed` writes the `settings` defaults from `config/*.example.*`.
- [ ] Repositories: `companies`, `resources`, `sources`, `jobs` (incl. `applyDiff`), `applications`, `runs`, `runSourceResults`, `settings`. Integration tests when `TEST_DATABASE_URL` is set.
- [ ] **Inspect the real sheet first**: print the tab names and headers of all tabs, then update `data-model.md → Sheet import` (Resources headers, Applications interview columns) and the alias lists.
- [ ] `import:sheet [--dry-run]`: Companies → Resources → sources → Applications, idempotent, with the report described in `data-model.md`.
- [ ] `detect.ts`: step 1 (URL patterns) and step 2 (HTML markers plus one level of links). Table tests using the URLs from the sheet. `sources:detect [--source] [--write]` prints `source | url | detected | config | note`.
- [ ] Adapters `ashby`, `lever`, `greenhouse`: record live fixtures first, then the fixture tests. `sources:test <id>` prints the jobs without writing.
- [ ] `core`: `normalize.ts`, `health.ts`, `diff.ts`, `validateExtraction.ts`, with unit tests (reopen, closing after 2 missed runs, untrusted sources don't close anything).
- [ ] `runScan.ts` steps 0–6, 10 and 12, with the advisory lock.

## Acceptance
- [ ] The import brings in all companies and applications; a second run reports 0 inserted. Spot-check 5 rows against the sheet (dates, links, status mapping).
- [ ] `sources:detect --write` configures **≥ 50%** of the companies that have a career URL. Print the rest (M4/M5 material).
- [ ] `pnpm worker scan --source <ashby-company> --no-notify` inserts jobs; a second run inserts 0 and updates `last_seen_at`.
- [ ] A job removed from the fixture is `closed` after 2 trusted runs (unit test).
- [ ] Two scans started at once → the second exits with "scan already running".
