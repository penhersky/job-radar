# M6 (deferred): AI setup and repair (with UI approval), and relevance scoring

Goal: the AI covers the long tail of custom career pages and ranks new jobs.

**Deferred.** Until then, configs come from an external LLM app through config import (M3/M4). When this milestone starts: `setup.ts`/`repair.ts` must only build an envelope and call the existing `proposeConfig` (origin `ai`); reuse the Paste-config preview component for the proposal view; make the `LLM_*` env vars required for the worker when `profile.scoring.enabled` or `AUTO_REPAIR` is on.

Needs: an LLM API key and models (`LLM_PROVIDER`, `LLM_API_KEY`, `LLM_SCORE_MODEL`, `LLM_SETUP_MODEL`).
Read: `docs/ai-setup-repair.md`, `docs/filtering-scoring.md` §2, `docs/web-ui.md → Sources`.

## Steps
- [ ] `packages/ai/llm.ts`: AI SDK provider factory (`anthropic` | `openai` | `openrouter`) that returns token usage from every call.
- [ ] `pageCapture.ts` (Playwright: cleaned rendered HTML, filtered JSON responses, static HTML).
- [ ] `setup.ts`: JSON path → HTML path → validate → one retry with the errors → result object. `repair.ts`: the same, with the previous config and error, plus the sanity check.
- [ ] `ai_setup` and `ai_repair` task types in the worker → `worker_tasks.result`.
- [ ] UI: *Set up with AI* / *Repair with AI* buttons; a proposal view (adapter, config JSON, preview table, validation, tokens) with **Approve** / **Discard**. Bulk "Set up all unconfigured" (queues tasks one after another, max 10 per batch).
- [ ] CLI equivalents: `sources:setup`, `sources:repair` with `--yes`.
- [ ] `AUTO_REPAIR` post-scan step (max 3; save only if the checks pass, otherwise leave a proposal).
- [ ] `scorer.ts` with `generateObject` and `ScoreSchema`, the post-processing rules, 2 calls at a time, the per-run cap, and an optional description fetch for html/browser jobs.
- [ ] UI: score badges, `score_detail` tooltip and side-sheet section, a min-score filter in Inbox and Jobs.
- [ ] `eval:score`: 20 labelled jobs in `apps/worker/eval/jobs.yaml`; prints agreement.

## Acceptance
- [ ] After AI setup, ≥ 90% of the companies with a career URL are `ok`; the rest are `manual` with a reason.
- [ ] No AI config is saved without passing `validateExtraction` and the safety checks.
- [ ] Breaking a selector by hand → AUTO_REPAIR fixes it within 2 runs, or leaves a proposal visible on the Sources board.
- [ ] Scoring agrees with the labels on ≥ 16 of 20.
- [ ] `runs.llm_tokens` is filled; the cost per day is visible on `/runs`.
