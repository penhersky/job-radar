# Claude Project for source configs

A claude.ai Project that writes extractor configs for the sources Job Radar's detection can't configure. Its output is an envelope for the config import (`docs/adapters.md → External config import`), so it goes through the same `proposeConfig` validation, safety checks and test run as everything else.

## Files
| File | Where it goes in the Project |
|---|---|
| `instructions.md` | **Project instructions**: paste the whole file |
| `knowledge/config-reference.md` | **Project knowledge**: upload |
| `knowledge/examples.md` | **Project knowledge**: upload |
| `schema.json` (optional, see below) | **Project knowledge**: upload |

This README stays in the repo. Don't upload it.

## Set up (once)
1. claude.ai → Projects → **Create project**, named for example "Job Radar configs".
2. **Set project instructions** → paste `instructions.md`.
3. **Add content** → upload the two files in `knowledge/`. Instead of uploading, you can use **Add content → GitHub** and select `docs/claude-project/knowledge/`, then click **Sync** after each change to those files (they must be pushed first).
4. Optional: add the exact JSON Schemas generated from the zod code:
   ```sh
   curl -s -H "Authorization: Bearer $CONFIG_API_TOKEN" https://<site>/api/config/schema > schema.json
   ```
   Upload `schema.json` too. It wins over the prose whenever they differ. Locally: `http://localhost:3000/api/config/schema` with the token from `.env`.

## Use it (per source)
1. Find what needs a config: the Sources board (Unconfigured and Broken groups; "Copy for config tool" copies `{ sourceId, ownerName, url, lastError }`), or `GET /api/config/sources?status=unconfigured`.
2. New chat in the Project: paste the source id, company, career URL, and the page's evidence. Pick one:
   - Ctrl+U (View Source) → copy the part that holds the job list. If the jobs are in there, an `html` config will do.
   - DevTools → Network → Fetch/XHR → reload → the request that returns the jobs: its URL, method, request body, plus the response (Copy → Copy response). This gives a `json` config, which is the most robust option.
   - DevTools → Elements → right-click the job-list container → Copy → Copy outerHTML. Use this for pages that build the list with JavaScript (no jobs in View Source); it gives a `browser` config.
   - For a broken source, also paste the current config and the error from the Sources board.
3. Copy the envelope it returns and import it:
   - UI: `/sources/<id>` → **Paste config** → *Validate & preview* → **Save** (browser configs: *Test in worker & save*, which saves only if the worker's test run passes).
   - API: `POST /api/sources/<id>/config?mode=validate`, then `mode=save` (bearer `CONFIG_API_TOKEN`); several at once with `POST /api/config/batch`.
   - CLI: save it as a file, then `pnpm worker sources:set-config <id> --file cfg.json` (runs browser configs locally; needs Chromium, see `docs/ops.md`).
4. If validation fails, paste the errors back into the same chat; the Project fixes the config.

## Keep it in sync
`knowledge/config-reference.md` promises the conventions implemented in `packages/adapters` (`src/generic/*`, `src/safety.ts`) and `packages/core/src/validateExtraction.ts`. When any of those change, update the reference, push, and **Sync** (or re-upload) in the Project.
