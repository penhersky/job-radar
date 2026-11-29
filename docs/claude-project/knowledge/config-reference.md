# Job Radar config reference

What Job Radar accepts as an extractor config, how it runs it, and the rules a config must pass before it is saved. Generated from the code in `packages/adapters` and `packages/core`; if `schema.json` is also in this Project, its JSON Schemas are exact and win over this text.

## The envelope

```json
{
  "version": 1,
  "adapter": "html",
  "config": { },
  "notes": "html from View Source of https://acme.dev/careers"
}
```

- `version`: always `1`.
- `adapter`: one of `ashby`, `lever`, `greenhouse`, `workable`, `workday`, `smartrecruiters`, `recruitee`, `rippling`, `json`, `html`, `browser`.
- `config`: a JSON object, validated by that adapter's schema (below).
- `notes`: optional, at most 500 characters. Saved next to the source; say what evidence you used.
- No other keys are allowed in the envelope.

Several sources at once (the batch API, at most 20 items):
```json
{ "version": 1, "items": [ { "sourceId": "acme", "adapter": "html", "config": { }, "notes": "…" } ] }
```

What happens to it: safety checks → schema check → one test run → the validation rules below → a preview of the first 20 jobs. It is saved only if all of that passes (a `browser` config is test-run by the worker and saved only if its run passes).

## Which adapters work today

| Adapter | Status |
|---|---|
| `ashby`, `lever`, `greenhouse` | live |
| `workable`, `workday`, `smartrecruiters`, `recruitee`, `rippling` | live (since milestone M4) |
| `json`, `html` | live (since M4); tested right away when imported |
| `browser` | live (since M4); runs only in the worker, so the import starts a worker test and saves on a pass |

---

## ATS adapters

An ATS config names a board. It never contains a URL (except Workday's `origin`). Slugs must match `[A-Za-z0-9][A-Za-z0-9._-]*` (at most 100 characters).

| Adapter | Config | How to recognise it (page URL, or `src`/`href`/script text in the HTML) |
|---|---|---|
| `ashby` | `{ "board": "elevenlabs" }` | `jobs.ashbyhq.com/{board}` (also `/embed`), `api.ashbyhq.com/posting-api/job-board/{board}` |
| `lever` | `{ "site": "palantir", "region": "global" }` (`region`: `global` or `eu`) | `jobs.lever.co/{site}`, `jobs.eu.lever.co/{site}` (→ `eu`), `api.lever.co/v0/postings/{site}` |
| `greenhouse` | `{ "token": "gitlab", "region": "global" }` (`region`: `global` or `eu`) | `boards.greenhouse.io/{token}`, `job-boards.greenhouse.io/{token}`, `job-boards.eu.greenhouse.io/{token}` (→ `eu`), `boards.greenhouse.io/embed/job_board?for={token}`, `boards-api.greenhouse.io/v1/boards/{token}`, `Grnhse.Settings.boardToken = "{token}"` |
| `workable` | `{ "account": "zyte" }` | `apply.workable.com/{account}`, `{account}.workable.com`. Not `jobs.workable.com/company/{id}/…`: that is Workable's job-search site, not an account. |
| `workday` | `{ "origin": "https://insulet.wd5.myworkdayjobs.com", "tenant": "insulet", "site": "insuletcareers" }` | `{tenant}.wd{N}.myworkdayjobs.com/[{locale}/]{site}`, or calls to `/wday/cxs/{tenant}/{site}/jobs`. `origin` must be exactly `https://{tenant}.wd{N}.myworkdayjobs.com`. |
| `smartrecruiters` | `{ "companyId": "Ubisoft2" }` (case as in the URL) | `careers.smartrecruiters.com/{companyId}`, `jobs.smartrecruiters.com/{companyId}` |
| `recruitee` | `{ "company": "channable" }` | `{company}.recruitee.com` (the careers page itself may be on the company's own domain; look for `recruitee.com` in scripts) |
| `rippling` | `{ "slug": "dynamo-ai" }` | `ats.rippling.com/{slug}/jobs` |

Ignore the job-specific tail of a URL (`/jobs/123`, `/j/abc`) and the query string. Job Radar's own detection already tries these patterns, and guesses Ashby, Lever and Greenhouse board names from the company name. So a source that reaches you usually has its ATS hidden: look in inline scripts, iframes and the `href` of the "Apply" links.

Large boards: Workday is always searched once per search term from the user's settings, and SmartRecruiters is searched the same way when the board has more than 2,000 jobs. You don't configure the terms.

---

## Generic adapters

### `json`: the page loads jobs from a JSON endpoint

```jsonc
{
  "request": {
    "url": "https://acme.dev/api/jobs",          // required, absolute
    "method": "GET",                             // "GET" (default) or "POST"
    "headers": { "Accept": "application/json" }, // optional, string values; no credential headers (see Safety)
    "body": { "query": "" }                      // optional; any JSON, sent for POST
  },
  "pagination": { "type": "none" },              // default; see below
  "itemsPath": "data.jobs",                      // required: dot path to the array of jobs
  "fields": {
    "title": "title",                            // required: dot path inside one item
    "url": "https://acme.dev/careers/{slug}",    // required: dot path, or a template with {path} placeholders
    "externalId": "id",                          // optional
    "location": "location.name",                 // optional
    "department": "team",                        // optional
    "postedAt": "publishedAt",                   // optional
    "remote": "isRemote"                         // optional
  }
}
```

Paths:
- Dot paths go through object keys: `data.jobs`, `location.name`. A numeric segment indexes an array: `offices.0.name`. `itemsPath: ""` means the response itself is the array.
- Paths are looked up, never evaluated: no JSONPath, filters, wildcards or expressions.
- If `itemsPath` doesn't lead to an array, the run fails with a `schema` error.

Fields:
- `fields.url` is either a dot path to the job's URL in the item (`"absoluteUrl"`) or a template that starts with `http://` or `https://` (`"https://acme.dev/careers/{slug}"`), where each `{…}` is a dot path in the item. Values are URL-encoded. A placeholder that is missing or not a string/number leaves that job without a URL. Use a template when the item only has an id or slug. A template's host must pass the safety rules; a dot path isn't checked (it isn't a URL).
- A relative URL found through a dot path (`"/careers/123"`) is resolved against `request.url`.
- `location`: a string, a number, or an array of strings (joined with `; `).
- `remote`: a boolean → remote yes/no; a string (`"Remote"`, `"Hybrid"`, `"On-site"`) → workplace type.
- `postedAt`: a date string (`"2026-11-25"`, ISO) or an epoch number in seconds or milliseconds.
- Items without a title or URL are kept as empty jobs, so a wrong path fails validation instead of silently returning fewer jobs.

Pagination, one of:
```jsonc
{ "type": "none" }
{ "type": "offset", "param": "offset", "sizeParam": "limit", "size": 50, "in": "query" } // size 1–1000; sizeParam optional
{ "type": "page", "param": "page", "start": 1, "in": "query" }                          // start defaults to 1
```
- `"in": "query"` sets the parameter in the URL; `"in": "body"` sets it in the JSON body, which then must be an object.
- Offset paging sends `param = page index × size` (and `sizeParam = size`); page paging sends `param = start + page index`.
- Paging stops at an empty page, a short page (shorter than `size`, or for `page` shorter than the first page), a page with no new job URLs (the endpoint ignores the parameter), 50 pages, or 2,000 jobs.
- If the endpoint accepts a large page size (`limit=500`), prefer `none` with that size in the URL.

The endpoint must work for an anonymous `curl`: no cookies, no `Authorization`, no CSRF or session token. GraphQL is fine as a `POST` with the query in `body`.

### `html`: jobs are in the server-rendered HTML

Job Radar fetches the page with a plain GET (no JavaScript, user agent `JobRadar/0.1`) and runs the selectors with cheerio.

```jsonc
{
  "url": "https://acme.dev/careers",
  "itemSelector": "ul[data-testid=job-list] > li",   // required: one match per job
  "fields": {
    "title": { "selector": "h3" },                   // required
    "url": { "selector": "a", "attr": "href" },      // required
    "location": { "selector": "[data-field=location]" },
    "department": { "selector": "span.team" }
  },
  "pagination": { "nextSelector": "a[rel=next]", "maxPages": 5 } // optional; maxPages 1–10
}
```

A field selector is `{ "selector"?: string, "attr"?: string }`:
- `selector` is relative to the item; the first match is used. Leave it out to use the item itself (useful when the item is the `<a>`): `"title": {}`, `"url": { "attr": "href" }`.
- `attr` reads an attribute. Leave it out to take the element's text. Text is collapsed to one line.
- Relative URLs are resolved against the page URL.
- `pagination.nextSelector` must match an element with an `href` (the first match is used). Next pages are followed only on the same registrable domain as `url`, never twice, up to `maxPages`.

Selectors: CSS as cheerio supports it, including attribute selectors (`[href*="/jobs/"]`, `[data-x=y]`), `:not()`, `:has()` and combinators. No XPath. Avoid `:contains()`: text changes more often than markup. An invalid selector fails with a `schema` error.

### `browser`: jobs appear only after JavaScript runs

The `html` config, plus:
```jsonc
{
  "url": "https://acme.dev/careers",
  "waitForSelector": "[data-testid=job-card]",  // required; usually the same as itemSelector
  "scrollToBottom": true,                       // optional; for lazy-loaded lists
  "timeoutMs": 30000,                           // optional; 1000–90000, default 30000
  "itemSelector": "[data-testid=job-card]",
  "fields": { "title": { "selector": "h3" }, "url": { "selector": "a", "attr": "href" } }
}
```
How it runs: Chromium opens the page (images, fonts and media blocked; no cookies from earlier visits), waits until `waitForSelector` exists in the DOM (`timeoutMs` for the page load and again for the selector), scrolls to the bottom until the page stops growing if `scrollToBottom` is set, then runs the `html` extraction on the rendered DOM. `pagination` works too: it opens the next link in the same tab. A source gets 120 seconds in total.

Use selectors from DevTools → Elements, which shows the rendered DOM. It is the slowest and most fragile option, so use it only when `json` and `html` can't work.

---

## Safety rules (a config that breaks one is rejected before any test run)

1. Every string under a key named `url`, `…Url` or `href`, at any depth, must be an absolute `http(s)` URL on **the source's own registrable domain** (`careers.acme.dev` and `api.acme.dev` are fine for `acme.dev`) or on a known job-board host: `ashbyhq.com`, `lever.co`, `greenhouse.io`, `workable.com`, `myworkdayjobs.com`, `myworkdaysite.com`, `smartrecruiters.com`, `recruitee.com`, `rippling.com`, `teamtailor.com`, `personio.de`, `personio.com`, `bamboohr.com`, `breezy.hr`, `factorial.com`, `pinpointhq.com`, `jobvite.com`, `icims.com`. Exception: a `json` config's `fields.url` is checked only when it is a template (starts with `http`); a dot path there is fine.
2. No credentials in URLs (`user:pass@`), no IP-address hosts, no `localhost`, `*.local`, `*.internal`, `*.lan`, `*.home.arpa`.
3. No credential headers in any `headers` object: `Cookie`, `Set-Cookie`, `Authorization`, `Proxy-Authorization`, or any name containing `api-key`/`api_key`/`apikey`, `token`, `secret`, `session` or `auth` (case-insensitive).
4. ATS slugs (`board`, `site`, `token`, `account`, `companyId`, `company`, and Workday's `tenant` and `site`, Rippling's `slug`) are plain slugs, never URLs or paths.
5. Workday's `origin` must be `https://{tenant}.wd{N}.myworkdayjobs.com`.

If the jobs live on a third-party host that isn't in the list, say so: the source's URL in Job Radar may need to change, or the host needs adding to the list in code.

## Validation rules (the test run must pass these to be saved)

On the jobs the config extracts:
- at least 1 job
- at least 90% have a plausible title: 3–150 characters and not a nav label (`about`, `about us`, `blog`, `login`, `log in`, `sign in`, `sign up`, `privacy`, `privacy policy`, `cookie(s)`, `cookie policy`, `cookie settings`, `contact`, `contact us`, `home`, `career(s)`, `jobs`, `all jobs`, `see all (jobs)`, `view all (jobs)`, `open positions`, `apply`, `learn more`, `read more`)
- at least 90% have an `http(s)` URL
- at least 80% of URLs are unique (so one "Apply" link shared by every card fails)
- titles aren't all identical
- no more than 2,000 jobs

Typical messages: `no jobs found`, `only 40% of items have a plausible job title (need 90%)`, `only 10% of URLs are unique (need 80%)`, `all titles are identical`.

## Repair

For a broken source you get the current config, the error and fresh evidence. Change as little as possible: usually one selector or path. Keep the adapter unless the site moved (for example to an ATS, which is then the better fix). Sanity check: if the old config found 5 or more jobs, the new count should be within ×0.3–×3 of that; say so when it isn't.

Error kinds you may see:
- `http`: a status code or a network error (the URL moved, or the host is down).
- `timeout`: the page or endpoint didn't answer in time (`browser`: the page didn't load within `timeoutMs`, or the source used up its 120 s).
- `blocked`: HTTP 401, 403, 429 or 451, usually a bot wall.
- `schema`: the config is invalid (wrong path in the message), `itemsPath` isn't an array, a selector is invalid, or the response shape changed.
- `parse`: extraction ran but failed the validation rules above; for `browser`, also "`<waitForSelector>` did not appear within … ms".
