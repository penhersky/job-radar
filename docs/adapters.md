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
- Record fixtures with `pnpm --filter @job-radar/adapters fixture <adapter> <slug> [eu]`. It calls the live endpoint once and keeps the first 15 jobs unchanged (`FIXTURE_KEEP` to change), so fixtures stay small but real. Recorded 2026-11-27: ashby `elevenlabs`, `supabase`; lever `palantir`, `spotify`; greenhouse `gitlab`, `vercel`. Recorded 2026-11-29: workable `zyte`, `stackbuilders`; workday `insulet.wd5/insuletcareers engineer` (slug `<tenant>.wd<N>/<site>`, then the search text; saved as `insulet-engineer.json`); smartrecruiters `Ubisoft2`; recruitee `channable`; rippling `dynamo-ai`.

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
Status: **OK** = well-known public endpoint. **confirmed** = checked against live data on that date. **VERIFY** = confirm against live data first, then update this doc.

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

### workable (confirmed 2026-11-29: variant A)
- `GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true` → `{ name, description, jobs: [{ title, shortcode, code, employment_type, telecommuting, department, url, shortlink, application_url, published_on, created_at, country, city, state, locations[{country, countryCode, city, region, hidden}], description(html), … }] }`. One request, no paging, descriptions included.
- **One row per job location**: a job in Dublin, London and Warsaw comes back three times with the same `shortcode`. The adapter merges rows by `shortcode`; location = the unique `city, country` values (hidden locations skipped) joined with `; `.
- URL = `url` (`https://apply.workable.com/j/{shortcode}`). `telecommuting` → `isRemote`. `published_on` (a date) → `posted_at`.
- Variant B (`POST /api/v3/accounts/{account}/jobs`, `nextPage` token, 10 per page, no descriptions) also works; not used.
- Seen: zyte, Stack Builders. `jobs.workable.com/company/{uid}/…` (the Workable job-board aggregator, e.g. Valsoft) is not an account URL and isn't detected.

### workday (confirmed 2026-11-29, unofficial)
- `POST {origin}/wday/cxs/{tenant}/{site}/jobs` with body `{"appliedFacets":{},"limit":20,"offset":0,"searchText":"<term>"}`; `limit` is 20 at most.
- Response: `{ total, jobPostings: [{ title, externalPath, locationsText, postedOn, remoteType?, bulletFields }] }`. **`total` is only set on the first page** (later pages say `0`). `postedOn` is relative text ("Posted 30+ Days Ago"), so `posted_at` stays empty. `remoteType` (`Hybrid`, `Remote`, `Field`, …) → workplace hint. `locationsText` like "2 Locations" is dropped (it would mislead the location filter).
- **Always search once per `searchTerms` entry** (or one empty search if there are none), page by 20 until a short page or `total`, up to `maxJobs`, and dedupe by `externalPath`. Seen: Insulet (157 matches for the default terms), Kyndryl.
- Job URL = `{origin}/{site}{externalPath}`: no locale segment needed (with and without `/en-US` both serve the job page).
- Config: `{ origin, tenant, site }`. Safety: `origin` must be `https://{tenant}.wd{N}.myworkdayjobs.com`; `tenant` and `site` are slugs.
- Requires `Content-Type: application/json` and `Accept: application/json`.

### smartrecruiters (confirmed 2026-11-29)
- `GET https://api.smartrecruiters.com/v1/companies/{companyId}/postings?limit=100&offset={n}[&q=<term>]`
- Response: `{ offset, limit, totalFound, content: [{ id, name, uuid, refNumber, company{identifier, name}, releasedDate, location{city, region, country, remote, hybrid, fullLocation}, department{label}, typeOfEmployment{label}, experienceLevel, customField[] }] }`. No descriptions in the list.
- Public URL: `https://jobs.smartrecruiters.com/{companyId}/{id}` (confirmed).
- An unknown `companyId` answers `200 { totalFound: 0, content: [] }`, not 404.
- Paging by `offset` until a short page or `totalFound`. A board with `totalFound > maxJobs` (BoschGroup: 5k+) is searched with `q=` once per `searchTerms` entry instead, deduped by `id`, like Workday.

### recruitee (confirmed 2026-11-29)
- `GET https://{company}.recruitee.com/api/offers/` (unknown company → 404)
- Response: `{ offers: [{ id, slug, title, careers_url, careers_apply_url, location, city, country, remote, hybrid, on_site, published_at ("2026-11-25 13:20:12 UTC"), department, employment_type_code ("fulltime_permanent"), description(html), requirements(html), salary{min, max, period, currency}, status, … }] }`. No paging.
- Description = `description` + `requirements` as text. Salary like `EUR 100,000–120,000 per year`. `careers_url` may be on the company's own domain (`jobs.channable.com`).

### rippling (confirmed 2026-11-29: JSON endpoint)
- Board URL: `https://ats.rippling.com/{slug}/jobs`. The page is Next.js; its job list comes from `GET https://ats.rippling.com/api/v2/board/{slug}/jobs?page={n}&pageSize=50` (the same shape it embeds in `__NEXT_DATA__` under `dehydratedState.queries[…"job-posts"]`).
- Response: `{ items: [{ id, name, url, department{name, displayName}, locations[{name, country, city, workplaceType (REMOTE | HYBRID | ON_SITE)}], language }], page, pageSize, totalItems, totalPages }`. **A job with several locations appears once per location** (same `id`): merged by `id`. No descriptions.
- `https://api.rippling.com/platform/api/ats/v1/board/{slug}/jobs` also answers (a flat array, one `workLocation` per row); not used.
- Seen: Dynamo AI.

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
Implemented in `packages/adapters/src/generic/` (`paths.ts`, `json.ts`): a small resolver for dot paths and `{field}` templates. No `eval`, no JSONPath; only own properties are read.
- Dot paths go through object keys; a numeric segment indexes an array (`offices.0.name`). `itemsPath: ""` means the response itself is the array.
- `fields.url` is a dot path to a full URL in the item, or a template whose `{path}` placeholders are resolved with the same dot paths (values URL-encoded). A relative URL from a dot path is resolved against the request URL.
- `remote`: a boolean → `isRemote`, a string → workplace hint. `postedAt`: a date string or an epoch (seconds or ms).
- Paging stops at a short or empty page, at `maxJobs`, at 50 pages, or when a page brings no new URLs (an endpoint that ignores the paging param). For `page` paging, "short" means shorter than the first page.
- Items without a title or URL are kept empty, so `validateExtraction` counts them and a wrong path fails validation instead of silently shrinking the list. A non-array `itemsPath` is a `schema` error.
- These conventions are promised to the external config generator (`docs/claude-project/knowledge/config-reference.md`); keep the two in sync.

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
Resolve relative URLs against the page URL. Field text is collapsed to one line; a bad selector is a `schema` error. Next-page links come from the page itself, so they are followed only on the config URL's own registrable domain, and never twice. The extraction (`extractHtml(html, config, pageUrl)` in `src/generic/html.ts`) is shared with the browser adapter.

### browser
The same config as `html`, plus `waitForSelector: string`, an optional `scrollToBottom: boolean`, and `timeoutMs` (default 30,000, max 90,000). Render with Playwright Chromium (one shared browser per run, a new context per source, and images, fonts and media blocked), then extract with the `html` logic from `page.content()`.
- Code: `BrowserConfig` (pure zod) is in the main entry, so the web app validates it and `/api/config/schema` publishes it. The adapter and `createBrowserPool` live behind `@job-radar/adapters/browser` (worker only; `playwright-core`, imported lazily). `withBrowser(defaultRegistry)` is the worker's registry.
- Pool: the Chromium headless shell launches on the first page request. Each source gets a fresh context with the polite UA, service workers blocked, and requests to IP-literal or private hosts aborted. Closing the page closes its context.
- Per page: `goto` (`domcontentloaded`) → `waitForSelector` (state `attached`) → optional scroll until the height stops growing (≤ ~8 s) → `extractHtml`. `pagination.nextSelector` navigates the same page, same site only.
- Errors: navigation timeout → `timeout`; HTTP 401/403/429/451 → `blocked`, other ≥ 400 → `http`; `waitForSelector` not found in time → `parse`; the source budget (120 s) closes the page → `timeout`.
- The HTTP client's per-host limit doesn't cover the page's own sub-requests; there is one page per source at a time.

### Safety for every config (`packages/adapters/src/safety.ts`, `checkConfigSafety`)
- Every string under a key named `url`, `*Url` or `href` (at any depth) must be on the same **registrable domain** as the source URL (`tldts`, no network) or a known job-board host (`KNOWN_JOB_HOSTS`: Ashby, Lever, Greenhouse, Workable, Workday, SmartRecruiters, Recruitee, Rippling, Teamtailor, Personio, BambooHR, Breezy, Factorial, Pinpoint, Jobvite, iCIMS). Otherwise reject the config. Without a source URL only known job-board hosts pass. Exception: a `json` config’s `fields.url` is checked only when it is a template (starts with `http`); otherwise it is a dot path such as `absoluteUrl`.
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
1. Safety checks on the raw config, so a foreign host or credential header is rejected with a clear message even for an adapter that doesn't exist yet.
2. Look the adapter up in the registry → `configSchema.safeParse(config)`. Schema errors are returned with their paths. Then the safety checks run again on the parsed config (defaults included). A `browser` config is checked against `BrowserConfig` (main entry) and then stops with `{ ok: null, needsWorkerTest: true }`, unless the context has a browser and a registry with the browser adapter (the worker: `test_source`, `sources:set-config`).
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
