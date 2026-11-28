# Adapters and ATS detection

## Adapter interface
```ts
export interface Adapter<C = unknown> {
  type: AdapterType;
  configSchema: z.ZodType<C>;
  /** Return ALL currently listed jobs for this source (or all matching searchTerms for huge boards). */
  fetchJobs(config: C, ctx: FetchContext): Promise<RawJob[]>;
}

export interface FetchContext {
  http: HttpClient;              // timeout, retries, per-host limit, UA
  browser?: () => Promise<BrowserPage>; // lazy; only browser adapter uses it
  log: Logger;
  signal: AbortSignal;
  searchTerms: string[];         // from settings.profile → filters.titles.searchTerms (Workday etc.)
  maxJobs: number;               // safety cap, default 2000
}
```
Rules:
- An adapter throws `SourceError` (with `kind: "http" | "parse" | "schema" | "timeout" | "blocked"`) on failure. It never returns an empty array to stand in for an error.
- Parse responses with zod. Unknown extra fields are fine (`.passthrough()` or don't declare them).
- Convert HTML descriptions to plain text (cheerio `.text()`, collapse whitespace) and truncate to 8,000 characters.
- Each adapter has a fixture test: raw JSON → `RawJob[]` snapshot.
- Record fixtures with `pnpm --filter @job-radar/adapters fixture <adapter> <slug> [eu]`. It calls the live endpoint once and keeps the first 15 jobs unchanged (`FIXTURE_KEEP` to change), so fixtures stay small but real. Recorded 2026-11-27: ashby `elevenlabs`, `supabase`; lever `palantir`, `spotify`; greenhouse `gitlab`, `vercel`.

## Detection (`packages/adapters/src/detect.ts`)
Deterministic and run before any AI. The input is the source URL. The output is `{ adapter, config } | null` plus a short explanation.

### Step 1: URL patterns
| Pattern (host/path) | Adapter | Config |
|---|---|---|
| `jobs.ashbyhq.com/{board}` | ashby | `{ board }` |
| `jobs.lever.co/{site}` | lever | `{ site, region: "global" }` |
| `jobs.eu.lever.co/{site}` | lever | `{ site, region: "eu" }` |
| `boards.greenhouse.io/{token}`, `job-boards.greenhouse.io/{token}`, `boards.eu.greenhouse.io/{token}`, `job-boards.eu.greenhouse.io/{token}` | greenhouse | `{ token, region }` |
| `apply.workable.com/{account}` | workable | `{ account }` |
| `{tenant}.wd{N}.myworkdayjobs.com/[{locale}/]{site}` | workday | `{ origin, tenant, site }` |
| `careers.smartrecruiters.com/{companyId}`, `jobs.smartrecruiters.com/{companyId}` | smartrecruiters | `{ companyId }` |
| `{company}.recruitee.com` | recruitee | `{ company }` |
| `ats.rippling.com/{slug}` | rippling | `{ slug }` |

Ignore the trailing job-specific parts of a URL (e.g. `/jobs/123`) and query strings.

### Step 2: HTML markers (custom domains, e.g. `elevenlabs.io/careers`)
GET the page as static HTML, then look in `src`/`href` attributes, inline scripts and iframes for:
- `jobs.ashbyhq.com/{board}` (also `/embed`) and `api.ashbyhq.com/posting-api/job-board/{board}`
- `boards.greenhouse.io/embed/job_board?for={token}`, `boards-api.greenhouse.io/v1/boards/{token}`, `Grnhse.Settings.boardToken = "{token}"`
- `jobs.lever.co/{site}`, `api.lever.co/v0/postings/{site}`
- `apply.workable.com/{account}`, `{account}.workable.com`
- `{tenant}.wd{N}.myworkdayjobs.com/...`
- `{company}.recruitee.com`, `ats.rippling.com/{slug}`, `smartrecruiters.com/{companyId}`

If nothing matches, follow **one** level of links on the same site whose text or href matches `/careers|jobs|open (roles|positions)|join us|vacancies/i` (at most 3 links) and repeat step 2.

### Step 2c: guess the board name
Many career pages render their job list with JavaScript, so the static HTML carries no ATS marker (seen on elevenlabs.io, railway.com, resend.com, …). If steps 1–2 found nothing usable, try boards named after the company on Ashby, Lever and Greenhouse: candidates are the site's main domain label (skipped for job platforms such as wellfound, linkedin, workable, paylocity, pinpointhq, …) and the company name without spaces or legal suffixes. A guess counts only if the board answers with **≥ 1 job**; the note says "guessed board name … please confirm". Real run 2026-11-27: 7 companies configured this way (ElevenLabs, Fivetran, Railway, Raya, Reedsy, Resend, Zefir).

### Step 3: verify
Run the detected adapter once. Success means it returns ≥ 1 job, or 0 jobs with a valid response shape (the company may have no openings). Save with `config_origin = "detect"`.

No match → status stays `unconfigured`. That source gets a config through **External config import** (below), or later through AI setup (M6). Detection runs inline in the web app (Add company, Sources → Detect) and in the worker before each scan, so it must not import Playwright.

---

## ATS adapters
Status: **OK** = well-known public endpoint. **VERIFY** = confirm against live data first, then update this doc.

### ashby (OK)
- `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`
- Response (confirmed): `{ apiVersion, jobs: [...] }`. Per job: `id`, `title`, `location`, `secondaryLocations[{location, address}]`, `department`, `team`, `isRemote` (may be null), `workplaceType` (`Remote` | `Hybrid` | `OnSite` | null), `employmentType` (`FullTime`, `PartTime`, …), `publishedAt`, `jobUrl`, `applyUrl`, `descriptionHtml`, `descriptionPlain`, `isListed`, `compensation{compensationTierSummary, scrapeableCompensationSalarySummary, …}`.
- Skip jobs with `isListed === false`. Location = `location` plus secondary locations joined with `; `. Salary = `compensationTierSummary`, else `scrapeableCompensationSalarySummary`. Employment type `FullTime` → `Full-time` etc.
- Seen in the sheet: Stello, Wynd Labs, Creem, ElevenLabs, Duna, Supabase, Anima, Enode, gamechanger, DuckDuckGo.

### lever (OK)
- `GET https://api.lever.co/v0/postings/{site}?mode=json` (EU: `https://api.eu.lever.co/v0/postings/{site}?mode=json`)
- Response (confirmed): an array. Fields: `id`, `text` (title), `hostedUrl`, `applyUrl`, `categories.{location, team, commitment, allLocations[]}`, `workplaceType` (`remote` | `hybrid` | `onsite` | `unspecified`), `country`, `createdAt` (epoch ms), `descriptionPlain` (intro only), `lists[{text, content(html)}]`, `additionalPlain`, optional `salaryRange{min, max, currency, interval}`.
- Description = `descriptionPlain` + each list (`text` + content as text) + `additionalPlain`. Location = `allLocations` joined with `; `, else `categories.location`. Salary like `USD 75,645–94,556 per year`.
- Paging: `skip` and `limit` exist. Use `limit=500` and page while a full page comes back. The EU host `api.eu.lever.co` resolves (confirmed).

### greenhouse (OK)
- `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`
- EU region (checked 2026-11-27): `boards-api.eu.greenhouse.io` does not resolve; EU boards live on `job-boards.eu.greenhouse.io`. The adapter calls the global API for both regions and keeps `region` only to rebuild board URLs. If a real EU board fails, revisit.
- Response (confirmed): `{ jobs: [{ id (number), title, absolute_url, location: { name }, updated_at, first_published, content, departments[], offices[], company_name, metadata[], … }], meta: { total } }`
- `content` is **HTML-entity-escaped HTML**: decode the entities first, then strip tags.
- `posted_at`: there is no reliable created date; use `first_published` if present, otherwise leave it empty (don't use `updated_at`).

### workable (VERIFY)
Try these in order and keep the one that works; document the result here:
- A: `GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true` → `{ jobs: [{ title, shortcode, url, city, country, telecommuting, published_on, ... }] }`
- B: `POST https://apply.workable.com/api/v3/accounts/{account}/jobs` with body `{"query":"","location":[],"department":[],"worktype":[],"remote":[]}`; it pages with a `nextPage` token.
- Seen: zyte.

### workday (OK, unofficial)
- `POST {origin}/wday/cxs/{tenant}/{site}/jobs` with body `{"appliedFacets":{},"limit":20,"offset":0,"searchText":"<term>"}`
- Response: `{ total, jobPostings: [{ title, externalPath, locationsText, postedOn, bulletFields }] }`. `postedOn` is relative text ("Posted 3 Days Ago"), so leave `posted_at` empty.
- Large employers (possibly CVS Health and Insulet, if detection confirms they're on Workday) have thousands of jobs. **Always search once per `searchTerms` entry**, page up to `maxJobs`, and dedupe by `externalPath`.
- Job URL = `{origin}/{site}{externalPath}` (VERIFY whether a locale segment is needed).
- Config: `{ origin, tenant, site }`.
- Requires `Content-Type: application/json` and `Accept: application/json`.

### smartrecruiters (OK, URL format VERIFY)
- `GET https://api.smartrecruiters.com/v1/companies/{companyId}/postings?limit=100&offset={n}`
- Response: `{ totalFound, content: [{ id, name, releasedDate, location: { city, country, remote }, department, typeOfEmployment }] }`
- Public URL: `https://jobs.smartrecruiters.com/{companyId}/{id}`

### recruitee (OK)
- `GET https://{company}.recruitee.com/api/offers/`
- Response: `{ offers: [{ id, title, careers_url, location, city, country, remote, published_at, department, description }] }`

### rippling (VERIFY / discover)
- Board URL: `https://ats.rippling.com/{slug}/jobs`. No documented public API is known here.
- M4 task: open the board in Playwright, capture the XHR/fetch JSON calls, and look for embedded `__NEXT_DATA__`. Use whichever is stable, implement it, and document the endpoint here. Fallback: the `browser` adapter with selectors.
- Seen: Dynamo AI, apoha.

### Seen in the sheet with no dedicated adapter (use the generic adapters)
`*.factorial.com` (ShippyPro), `teambase.hr`, `recruiting.*` (Truckerpath, likely Paylocity or UKG), `careers.fikajobs.ai`, and custom sites (Railway, Resend, Tempo, Zefir, Raya). If one platform shows up 3+ times, promote it to a dedicated adapter.

---

## Adapter registry (`packages/adapters/src/registry.ts`)
`AdapterType → Adapter` for every non-browser adapter. The browser adapter registers itself from the separate entry point `@job-radar/adapters/browser` (worker only). Detection, `sources:test`, the scan and config import all look adapters up here; adding an adapter to the registry makes it importable automatically.

## Generic adapters (configs usually produced by an LLM: externally now, in-app from M6)

### json
For sites whose page loads jobs from a JSON endpoint.
```ts
const JsonConfig = z.object({
  request: z.object({
    url: z.string().url(),
    method: z.enum(["GET", "POST"]).default("GET"),
    headers: z.record(z.string()).optional(),     // no cookies/auth allowed
    body: z.unknown().optional(),
  }),
  pagination: z.discriminatedUnion("type", [
    z.object({ type: z.literal("none") }),
    z.object({ type: z.literal("offset"), param: z.string(), sizeParam: z.string().optional(), size: z.number(), in: z.enum(["query","body"]) }),
    z.object({ type: z.literal("page"), param: z.string(), start: z.number().default(1), in: z.enum(["query","body"]) }),
  ]).default({ type: "none" }),
  itemsPath: z.string(),                 // dot path, e.g. "data.jobs"
  fields: z.object({
    externalId: z.string().optional(),   // dot path within item
    title: z.string(),
    url: z.string(),                     // dot path OR template "https://x.com/jobs/{slug}"
    location: z.string().optional(),
    department: z.string().optional(),
    postedAt: z.string().optional(),
    remote: z.string().optional(),
  }),
});
```
Write a small resolver for dot paths and `{field}` templates. Don't use `eval` or JSONPath libraries that execute expressions.

### html
For server-rendered job lists.
```ts
const HtmlConfig = z.object({
  url: z.string().url(),
  itemSelector: z.string(),
  fields: z.object({
    title: FieldSel,                     // { selector?: string; attr?: string } — selector relative to item; omit = item itself
    url: FieldSel,                       // usually { selector: "a", attr: "href" }
    location: FieldSel.optional(),
    department: FieldSel.optional(),
  }),
  pagination: z.object({ nextSelector: z.string(), maxPages: z.number().max(10) }).optional(),
});
```
Resolve relative URLs against the page URL.

### browser
The same config as `html`, plus `waitForSelector: string`, an optional `scrollToBottom: boolean`, and `timeoutMs` (default 30,000). Render with Playwright Chromium (one shared browser per run, a new context per source, and images, fonts and media blocked), then extract with the `html` logic from `page.content()`.

### Safety for every config (`packages/adapters/src/safety.ts`, `checkConfigSafety`)
- Every string under a key named `url`, `*Url` or `href` (at any depth) must be on the same **registrable domain** as the source URL (`tldts`, no network) or a known job-board host (`KNOWN_JOB_HOSTS`: Ashby, Lever, Greenhouse, Workable, Workday, SmartRecruiters, Recruitee, Rippling, Teamtailor, Personio, BambooHR, Breezy, Factorial, Pinpoint, Jobvite, iCIMS). Otherwise reject the config. Without a source URL only known job-board hosts pass.
- URLs must not contain credentials (`user:pass@`).
- ATS configs name a board, not a URL: `board` / `site` / `token` / `account` / `companyId` / `company` must be plain slugs (`[A-Za-z0-9._-]`), so they can't steer the request path.
- No credential headers in any `headers` object: `Cookie`, `Authorization`, `Proxy-Authorization`, and names containing `api-key`, `token`, `secret`, `session` or `auth` (case-insensitive).
- Only `http(s)` URLs; no IP-literal hosts (v4 or v6), `localhost`, `*.local`, `*.internal`, `*.lan`, `*.home.arpa` (the web app runs these requests server-side). Hostnames aren't resolved, so DNS rebinding isn't covered; the registrable-domain rule limits the blast radius.

---

## External config import (M3; generic adapters join in M4)
Configs for pages that detection can't handle are generated by an LLM **in a separate app** and brought in here. Every entry point calls one service, so validation is identical everywhere and in-app AI (M6) can reuse it.

### Envelope (`packages/config/src/configImport.ts`, zod)
```jsonc
// single (UI paste, POST /api/sources/{id}/config, sources:set-config)
{ "version": 1,
  "adapter": "html",                 // any AdapterType
  "config": { /* validated by that adapter's configSchema */ },
  "notes": "generated by <tool> from https://example.com/careers" }  // optional, ≤ 500 chars → sources.notes

// batch (POST /api/config/batch), max 20 items
{ "version": 1,
  "items": [ { "sourceId": "railway", "adapter": "html", "config": { … }, "notes": "…" } ] }
```
The UI paste box also accepts a bare config object if the adapter is chosen in a select next to it.

### `proposeConfig` (`packages/adapters/src/proposeConfig.ts`, no Playwright import)
`proposeConfig({ source, adapter, config }, ctx) → Promise<Proposal>`
1. Safety checks on the raw config, so a foreign host or credential header is rejected with a clear message even for an adapter that doesn't exist yet. A `browser` config stops here with `{ ok: null, needsWorkerTest: true }`.
2. Look the adapter up in the registry → `configSchema.safeParse(config)`. Schema errors are returned with their paths. Then the safety checks run again on the parsed config (defaults included).
3. Test run: `fetchJobs` → `normalize` → `validateExtraction` in setup mode (≥ 1 job). A failing run is reported as an error, not thrown.
4. Return `{ ok, errors: {path, message}[], adapter, config (parsed, with defaults), preview: first 20 normalized jobs, count, validation, matching?, needsWorkerTest? }`. With `ctx.filters`, each preview job carries its rule-filter result and `matching` counts pass / review / reject.
It **never writes**. Saving is `sourcesRepo.saveConfig(id, adapter, config, "external", notes)`: sets `adapter`, `adapter_config`, `config_origin = external`, `status = ok`, `consecutive_failures = 0`, `last_error = null`. Callers save only a proposal with `ok = true`.

### Entry points
| Where | How | Saves when |
|---|---|---|
| UI `/sources/[id]` → **Paste config** | textarea → *Validate & preview* (`POST /api/sources/:id/config?mode=validate`) → preview table + errors → **Save** | the user clicks Save on a passing proposal |
| `POST /api/sources/{id}/config?mode=validate\|save` | bearer `CONFIG_API_TOKEN`, JSON envelope body | `mode=save` and the proposal passes. Browser configs → `202 { taskId }`: a `test_source` task with `saveOnPass: true` runs in the worker and saves on success |
| `POST /api/config/batch?mode=validate\|save` | same, batch envelope | per item; response `{ results: [{sourceId, ok, errors, count, taskId?}] }` |
| `pnpm worker sources:set-config <id> --file cfg.json [--yes]` | local; can test browser configs directly | after the preview, on `y` or `--yes` |

Supporting API endpoints (same token):
- `GET /api/config/schema` → `{ envelope: JSONSchema, adapters: { [type]: JSONSchema }, examples: { json, html, browser }, guidelines: string }`. Generated with zod v4 `z.toJSONSchema` from the registry, so it never drifts. `guidelines` repeats the selector rules from `ai-setup-repair.md → LLM call`, so the external tool can paste it into its prompt.
- `GET /api/config/sources?status=unconfigured|broken|…` → `[{ id, ownerName, url, status, adapter, lastError }]`: what still needs a config.

API rules: `Authorization: Bearer <CONFIG_API_TOKEN>` compared in constant time; a wrong token → 401, an unset token → 503 (the API is off by default). Without an `Authorization` header the routes accept the signed-in session instead (the UI's Paste config), so anonymous requests get 401. The routes are outside the session proxy's matcher. zod on every body; each import runs within `INLINE_TIMEOUT_MS`, and `/api/config/batch` processes items one after another inside one budget: items that don't fit come back with `timedOut: true` to resend. Requests use the shared polite HTTP client (≤ 4 in flight, 1 per host).
