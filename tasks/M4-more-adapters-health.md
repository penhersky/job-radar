# M4: Remaining ATS adapters, generic adapters, source health

Goal: cover most of the remaining sources without in-app AI: dedicated ATS adapters, plus generic `json`/`html`/`browser` adapters whose configs come from the external LLM app through config import.

Read: `docs/adapters.md` (all), `docs/pipeline.md` step 5, `docs/ai-setup-repair.md → validateExtraction`.

## Steps
- [ ] Verify and implement `workable` (pick variant A or B and document it), `workday` (searchTerms paging, dedupe, `maxJobs`), `smartrecruiters`, `recruitee`. Fixture tests for each.
- [ ] `rippling`: discovery (see adapters.md). Document the endpoint and implement it, or fall back to `browser` and document that.
- [ ] Generic `json` adapter (dot-path and template resolver, pagination) and `html` adapter (cheerio, relative URLs, optional next-page). Unit tests. Register them, so paste/API and `/api/config/schema` pick them up; add one worked example per generic adapter to the schema endpoint.
- [ ] `packages/adapters/src/browser`: lazy Playwright, one browser per run, a context per source, images/fonts/media blocked; the `browser` adapter. Exported from a **separate entry point** (`@job-radar/adapters/browser`) so the web app can't pull it in by accident.
- [ ] The config safety checks from `adapters.md` (allowed domains, no cookies or auth headers).
- [ ] Generate `html`/`browser` configs for 2–3 custom sites from the sheet (e.g. railway.com/careers, resend.com/careers) with the external LLM app, and import them via Paste config or the API, to prove the generic adapters and the import path work (`config_origin = external`).
- [ ] Digest "Needs attention" section, plus on Mondays the counts for `manual` and `unconfigured` sources.
- [ ] Sources detail page: a health sparkline from `run_source_results`.
- [ ] `test_source` task type for browser sources (UI Test button → worker), including imported browser configs (`saveOnPass: true` → saved only if `validateExtraction` passes; the API returns `202 { taskId }`).

## Acceptance
- [ ] ≥ 75% of the companies with a career URL are `ok`.
- [ ] A forced failure → `suspect` after run 1, `broken` after run 2, shown in the digest and on the Sources board, and its jobs not closed.
- [ ] A browser source works in GitHub Actions with the Playwright cache.
- [ ] Large Workday boards return only search-term matches within `maxJobs`.
- [ ] An imported `browser` config → the worker test runs, and the source is saved only when it passes.
