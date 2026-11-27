# AI setup and repair (M5)

The AI produces **configs** for the `json`, `html` or `browser` adapters. It never produces code. Every proposed config is validated by running it before it's saved.

## Entry points
- **UI** (main path): Sources → *Set up with AI* / *Repair with AI* → `worker_tasks` (`ai_setup` / `ai_repair`) → the worker stores a **proposal** in `worker_tasks.result` → the user clicks **Approve** or **Discard** in the UI.
- **CLI**: `pnpm worker sources:setup <id> [--yes]` and `pnpm worker sources:repair <id> [--yes]` (same code, preview printed in the terminal).

## Flow
```
1. Deterministic detection (adapters/detect.ts). Found → verify → save → done (config_origin=detect).
2. Capture page (ai/pageCapture.ts) with Playwright:
     - navigate, wait for network idle (max 20s), scroll to bottom once
     - collect JSON responses: content-type json, status 200, size < 2 MB, same site or known ATS host
     - rendered HTML → cleaned (drop script/style/svg/noscript/iframe, comments, inline styles,
       data-* attrs except data-testid; collapse whitespace; truncate to ~60k chars)
     - also fetch the static HTML via plain GET (to decide html vs browser)
3. Try the JSON path: if any captured response looks like a list of jobs
   (heuristic: an array with ≥ 2 objects that have a "title"/"name"/"text" key), send the LLM
   a summary per candidate response: URL, method, request body, top-level keys, array path,
   and the first 2 items (truncated). Ask for a JsonConfig (schema in adapters.md).
4. Otherwise, the HTML path: send the cleaned HTML and ask for an HtmlConfig. Validate it against the
   static HTML first. If that yields no jobs, validate against the rendered HTML and save as `browser`
   (with a waitForSelector = itemSelector).
5. Validate (below). If validation fails, retry once, sending the validation errors back to the LLM.
6. Result = { adapter, config, preview: first 20 RawJobs, count, validation, tokens }.
   UI task: store it in worker_tasks.result and stop (approval happens in the UI).
   CLI: print the preview table and ask "Save? [y/N]" unless --yes.
7. On approve: save adapter + adapter_config to the source, status=ok, config_origin=ai.
8. If everything fails: the task fails with a reason; the UI offers "Mark manual".
```

### LLM call
Use AI SDK `generateObject` with the target zod schema (`JsonConfig` or `HtmlConfig`). The system prompt states:
- "Return selectors and paths only. Prefer stable selectors (semantic tags, data-* attributes, ids) over generated class names such as `css-1x2y3z` or `sc-abc`."
- "The item selector must match one element per job posting, not navigation, filters or footer links."
- "URLs must be job detail or apply links."
Include the source URL and company name for context.

## `validateExtraction` (`core/validateExtraction.ts`, pure, shared with the scan)
Input: `RawJob[]` and the source URL. Output: `{ ok, errors[], stats }`.
- ≥ 1 job (setup only; during a scan, 0 is handled by the health rules)
- ≥ 90% of items have a title 3–150 characters long that isn't in a nav blacklist (`about|blog|login|sign in|privacy|cookie|contact|home|careers|all jobs|see all`)
- ≥ 90% of items have a URL that parses as http(s)
- Unique URLs make up ≥ 80% of the items, and titles aren't all identical
- The count is ≤ `maxJobs`
- During a scan this function also runs on adapter output. A failure counts as a `parse` error for health.

## Repair: `pnpm sources:repair <id>` and `AUTO_REPAIR`
- Same flow as setup, but the prompt also includes the **previous config**, the **error** and the previous job count. The LLM is asked to fix the selectors or path with minimal changes.
- Sanity check: the new count must be > 0, and if the previous count was ≥ 5, the new count must be within ×0.3–×3 of it. Otherwise, require a manual confirmation.
- `AUTO_REPAIR=true` (in CI): after the scan, try to repair up to 3 sources whose status became `broken` in this run. Save directly only if validation **and** the sanity check pass; otherwise leave a pending proposal as an `ai_repair` task result for the UI. Record attempts in `runs.error` and mention the result in the digest ("🔧 auto-repaired: X").
- Repair is never attempted for adapters with a dedicated ATS type. For those, a failure usually means the board was renamed or moved, so re-run detection instead.

## Cost guardrails
- Truncate inputs (60k chars of HTML, 2 response samples).
- Setup is a one-off per source. Log total tokens per task.
- Model from `LLM_SETUP_MODEL` (may be stronger) and `LLM_SCORE_MODEL` (cheap and fast).
