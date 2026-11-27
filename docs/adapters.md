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

### Step 3: verify
Run the detected adapter once. Success means it returns ≥ 1 job, or 0 jobs with a valid response shape (the company may have no openings). Save with `config_origin = "detect"`.

No match → status stays `unconfigured`. That source goes to AI setup (M5). Detection runs inline in the web app (Add company, Sources → Detect) and in the worker before each scan, so it must not import Playwright.

---

## ATS adapters
Status: **OK** = well-known public endpoint. **VERIFY** = confirm against live data first, then update this doc.

### ashby (OK)
- `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`
- Response: `{ jobs: [...] }`. Expected per-job fields include `id`, `title`, `location`, `secondaryLocations`, `department`, `team`, `isRemote`, `workplaceType`, `employmentType`, `publishedAt`, `jobUrl`, `applyUrl`, `descriptionPlain`, `isListed`, `compensation`. Confirm with the fixture.
- Skip jobs with `isListed === false`. Location = `location` plus secondary locations joined with `; `. Salary = the compensation summary string if present.
- Seen in the sheet: Stello, Wynd Labs, Creem, ElevenLabs, Duna, Supabase, Anima, Enode, gamechanger, DuckDuckGo.

### lever (OK)
- `GET https://api.lever.co/v0/postings/{site}?mode=json` (EU: `https://api.eu.lever.co/v0/postings/{site}?mode=json`)
- Response: an array. Fields: `id`, `text` (title), `hostedUrl`, `categories.{location, team, commitment, allLocations}`, `workplaceType`, `createdAt` (epoch ms), `descriptionPlain`, `salaryRange`.
- Paging: `skip` and `limit` exist. Use `limit=500` and page while a full page comes back.

### greenhouse (OK)
- `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true` (EU region: VERIFY the host)
- Response: `{ jobs: [{ id, title, absolute_url, location: { name }, updated_at, content, departments[], offices[] }] }`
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

## Generic adapters (configs usually produced by AI setup)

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

### Safety for generic configs
- The `request.url` and `url` host must be the same registrable domain as the source URL, or a known ATS or API host. Otherwise reject the config.
- No cookies and no `Authorization` headers.
