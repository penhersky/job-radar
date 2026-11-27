# M4: Remaining ATS adapters, generic adapters, source health

Goal: cover most of the remaining sources without AI.

Read: `docs/adapters.md` (all), `docs/pipeline.md` step 5, `docs/ai-setup-repair.md → validateExtraction`.

## Steps
- [ ] Verify and implement `workable` (pick variant A or B and document it), `workday` (searchTerms paging, dedupe, `maxJobs`), `smartrecruiters`, `recruitee`. Fixture tests for each.
- [ ] `rippling`: discovery (see adapters.md). Document the endpoint and implement it, or fall back to `browser` and document that.
- [ ] Generic `json` adapter (dot-path and template resolver, pagination) and `html` adapter (cheerio, relative URLs, optional next-page). Unit tests.
- [ ] `packages/adapters/src/browser`: lazy Playwright, one browser per run, a context per source, images/fonts/media blocked; the `browser` adapter. Exported from a **separate entry point** (`@job-radar/adapters/browser`) so the web app can't pull it in by accident.
- [ ] The config safety checks from `adapters.md` (allowed domains, no cookies or auth headers).
- [ ] Hand-write `html`/`browser` configs for 2–3 custom sites from the sheet (e.g. railway.com/careers, resend.com/careers) through the UI config editor, to prove the generic adapters work (`config_origin = manual`).
- [ ] Digest "Needs attention" section, plus on Mondays the counts for `manual` and `unconfigured` sources.
- [ ] Sources detail page: a health sparkline from `run_source_results`.
- [ ] `test_source` task type for browser sources (UI Test button → worker).

## Acceptance
- [ ] ≥ 75% of the companies with a career URL are `ok`.
- [ ] A forced failure → `suspect` after run 1, `broken` after run 2, shown in the digest and on the Sources board, and its jobs not closed.
- [ ] A browser source works in GitHub Actions with the Playwright cache.
- [ ] Large Workday boards return only search-term matches within `maxJobs`.
