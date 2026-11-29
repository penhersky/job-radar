# M4: Remaining ATS adapters, generic adapters, source health

Goal: cover most of the remaining sources without in-app AI: dedicated ATS adapters, plus generic `json`/`html`/`browser` adapters whose configs come from the external LLM app through config import.

Read: `docs/adapters.md` (all), `docs/pipeline.md` step 5, `docs/ai-setup-repair.md → validateExtraction`.

## Steps
- [x] Verify and implement `workable` (pick variant A or B and document it), `workday` (searchTerms paging, dedupe, `maxJobs`), `smartrecruiters`, `recruitee`. Fixture tests for each. (Workable: variant A; all confirmed 2026-11-29 in `docs/adapters.md`.)
- [x] `rippling`: discovery (see adapters.md). Document the endpoint and implement it, or fall back to `browser` and document that. (JSON endpoint `ats.rippling.com/api/v2/board/{slug}/jobs`; no browser needed.)
- [x] Generic `json` adapter (dot-path and template resolver, pagination) and `html` adapter (cheerio, relative URLs, optional next-page). Unit tests. Register them, so paste/API and `/api/config/schema` pick them up; add one worked example per generic adapter to the schema endpoint.
- [x] `packages/adapters/src/browser`: lazy Playwright, one browser per run, a context per source, images/fonts/media blocked; the `browser` adapter. Exported from a **separate entry point** (`@job-radar/adapters/browser`) so the web app can't pull it in by accident.
- [x] The config safety checks from `adapters.md` (allowed domains, no cookies or auth headers). Note: `checkConfigSafety` treats every string under a `url` key as an absolute URL, so a `json` config's `fields.url` dot path (`"absoluteUrl"`) is rejected today. Check `fields.url` only when it's a template (starts with `http`). (Done.)
- [x] Update `docs/claude-project/knowledge/config-reference.md` (the "Which adapters work today" table and any schema changes) and re-sync the Claude Project. (The untracked folder was lost on 2026-11-29; rewritten from the code and now committed. `src/claudeProject.test.ts` checks every example envelope against the real schemas and safety rules. Re-sync the Project after pushing.)
- [ ] Generate `html`/`browser` configs for 2–3 custom sites from the sheet (e.g. railway.com/careers, resend.com/careers) with the external LLM app, and import them via Paste config or the API, to prove the generic adapters and the import path work (`config_origin = external`).
- [x] Digest "Needs attention" section, plus on Mondays the counts for `manual` and `unconfigured` sources.
- [x] Sources detail page: a health sparkline from `run_source_results`. (built in M3; checked against web-ui.md.)
- [x] `test_source` task type for browser sources (UI Test button → worker), including imported browser configs (`saveOnPass: true` → saved only if `validateExtraction` passes; the API returns `202 { taskId }`).

## Acceptance
- [ ] ≥ 75% of the companies with a career URL are `ok`.
- [x] A forced failure → `suspect` after run 1, `broken` after run 2, shown in the digest and on the Sources board, and its jobs not closed. (runScan test + live on the local DB: Kit → suspect → broken, digest preview, job still open.)
- [ ] A browser source works in GitHub Actions with the Playwright cache.
- [x] Large Workday boards return only search-term matches within `maxJobs`. (Insulet: 102 search-term matches of 157; maxJobs cap in unit tests.)
- [ ] An imported `browser` config → the worker test runs, and the source is saved only when it passes.
