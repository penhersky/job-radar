# Worked examples

Each example shows the evidence a user pastes and the envelope to return. The sites are placeholders (`acme.dev`, `globex.io`, …); the shapes and rules are the real ones from `config-reference.md`.

---

## 1. An ATS hidden in an iframe → use the ATS adapter

Source `initech`, career page `https://initech.com/careers`. View Source shows no jobs, but:
```html
<div id="grnhse_app"></div>
<script src="https://boards.greenhouse.io/embed/job_board/js?for=initech"></script>
```
The job list comes from Greenhouse board `initech`. A dedicated adapter beats any generic config:
```json
{ "version": 1, "adapter": "greenhouse", "config": { "token": "initech", "region": "global" }, "notes": "Greenhouse embed (for=initech) on https://initech.com/careers" }
```
Same idea for `jobs.ashbyhq.com/<board>/embed` (→ `ashby`), `jobs.lever.co/<site>` links on the Apply buttons (→ `lever`), `ats.rippling.com/<slug>/jobs` (→ `rippling`).

---

## 2. A JSON endpoint with only a slug per job → `json` with a URL template

Source `acme`, career page `https://acme.dev/careers`. DevTools → Network → Fetch/XHR shows `GET https://acme.dev/api/careers/jobs?lang=en` returning:
```json
{
  "data": {
    "jobs": [
      { "id": 812, "slug": "senior-backend-engineer", "title": "Senior Backend Engineer", "team": { "name": "Platform" },
        "offices": [{ "name": "Berlin" }, { "name": "Remote (EU)" }], "remote": true, "published": "2026-11-20T09:00:00Z" },
      { "id": 815, "slug": "product-designer", "title": "Product Designer", "team": { "name": "Design" },
        "offices": [{ "name": "Berlin" }], "remote": false, "published": "2026-11-24T12:30:00Z" }
    ]
  }
}
```
Job pages live at `https://acme.dev/careers/<slug>` (seen by clicking a job).
```json
{
  "version": 1,
  "adapter": "json",
  "config": {
    "request": { "url": "https://acme.dev/api/careers/jobs?lang=en", "method": "GET", "headers": { "Accept": "application/json" } },
    "pagination": { "type": "none" },
    "itemsPath": "data.jobs",
    "fields": {
      "externalId": "id",
      "title": "title",
      "url": "https://acme.dev/careers/{slug}",
      "location": "offices.0.name",
      "department": "team.name",
      "postedAt": "published",
      "remote": "remote"
    }
  },
  "notes": "jobs JSON from DevTools → Network on https://acme.dev/careers"
}
```
Note: `offices.0.name` takes the first office only. If every office matters and the item has a flat list of strings, point `location` at that array instead (it is joined with `; `).

---

## 3. A POST endpoint with paging in the body → `json` with offset pagination

Source `globex`, career page `https://globex.io/jobs`. The request is `POST https://api.globex.io/v2/postings/search` with body `{"query":"","offset":0,"limit":20}` and the response:
```json
{ "total": 57, "results": [ { "uid": "a1f", "name": "Data Engineer", "location": "Lisbon, Portugal", "link": "/jobs/a1f", "workMode": "Hybrid" } ] }
```
`api.globex.io` is on the source's domain (`globex.io`), and `link` is relative, so it is resolved against the request URL:
```json
{
  "version": 1,
  "adapter": "json",
  "config": {
    "request": { "url": "https://api.globex.io/v2/postings/search", "method": "POST", "body": { "query": "" } },
    "pagination": { "type": "offset", "param": "offset", "sizeParam": "limit", "size": 20, "in": "body" },
    "itemsPath": "results",
    "fields": { "externalId": "uid", "title": "name", "url": "link", "location": "location", "remote": "workMode" }
  },
  "notes": "POST search endpoint seen in DevTools on https://globex.io/jobs; 20 per page"
}
```
Paging sends `offset` 0, 20, 40 … and stops at the short last page. Careful: a relative `link` resolves against `api.globex.io`, so check the preview's URLs. If they should be on `globex.io`, use a template instead: `"url": "https://globex.io{link}"` won't work (the value is URL-encoded), so use `"https://globex.io/jobs/{uid}"`.

---

## 4. Server-rendered list where each item is a link → `html`

Source `umbrella`, career page `https://www.umbrella.co/careers`. View Source contains:
```html
<section class="openings">
  <a class="opening" href="/careers/frontend-engineer-123">
    <span class="opening__title">Frontend Engineer</span>
    <span class="opening__meta">Engineering · Remote</span>
  </a>
  <a class="opening" href="/careers/sre-124">
    <span class="opening__title">Site Reliability Engineer</span>
    <span class="opening__meta">Infrastructure · Amsterdam</span>
  </a>
</section>
<nav class="pager"><a rel="next" href="/careers?page=2">Next</a></nav>
```
The item is the `<a>` itself, so `url` reads the item's own `href` (no `selector`):
```json
{
  "version": 1,
  "adapter": "html",
  "config": {
    "url": "https://www.umbrella.co/careers",
    "itemSelector": "section.openings > a[href*='/careers/']",
    "fields": {
      "title": { "selector": ".opening__title" },
      "url": { "attr": "href" },
      "location": { "selector": ".opening__meta" }
    },
    "pagination": { "nextSelector": "nav.pager a[rel=next]", "maxPages": 5 }
  },
  "notes": "server-rendered list in View Source of https://www.umbrella.co/careers, paged"
}
```
`.opening__meta` holds "Engineering · Remote"; it is fine as a location (the filter reads "Remote" in it). There is no separate department element, so `department` is left out.

---

## 5. Client-rendered list → `browser`

Source `hooli`, career page `https://hooli.xyz/careers`. View Source has only `<div id="root"></div>` and script tags; no JSON request in Network looks usable (it needs a session token). DevTools → Elements → outerHTML of the list:
```html
<ul data-testid="job-list">
  <li data-testid="job-card"><a href="/careers/4312"><h3>Machine Learning Engineer</h3></a><p class="sc-x8f2 loc">Remote — US</p></li>
  <li data-testid="job-card"><a href="/careers/4317"><h3>Staff Backend Engineer</h3></a><p class="sc-x8f2 loc">London</p></li>
</ul>
```
`sc-x8f2` is a generated class; `loc` and the `data-testid` attributes are stable:
```json
{
  "version": 1,
  "adapter": "browser",
  "config": {
    "url": "https://hooli.xyz/careers",
    "waitForSelector": "[data-testid=job-card]",
    "scrollToBottom": true,
    "itemSelector": "[data-testid=job-card]",
    "fields": {
      "title": { "selector": "h3" },
      "url": { "selector": "a", "attr": "href" },
      "location": { "selector": "p.loc" }
    }
  },
  "notes": "client-rendered list (outerHTML from DevTools) on https://hooli.xyz/careers; JSON endpoint needs a session token"
}
```
On import this starts a worker test; the config is saved only if that run passes.

---

## 6. Repair: the markup changed

Source `umbrella` (example 4) is broken with `parse: extraction looks wrong: only 0% of items have a plausible job title (need 90%)`. Fresh View Source shows the title element renamed:
```html
<a class="opening" href="/careers/frontend-engineer-123"><h3 class="opening-title">Frontend Engineer</h3> …
```
Change only the title selector and return the whole envelope:
```json
{
  "version": 1,
  "adapter": "html",
  "config": {
    "url": "https://www.umbrella.co/careers",
    "itemSelector": "section.openings > a[href*='/careers/']",
    "fields": {
      "title": { "selector": "h3" },
      "url": { "attr": "href" },
      "location": { "selector": ".opening__meta" }
    },
    "pagination": { "nextSelector": "nav.pager a[rel=next]", "maxPages": 5 }
  },
  "notes": "repair: title moved to <h3 class=opening-title>; selector now h3"
}
```
`h3` rather than `.opening-title`: the tag survived the rename, the class didn't.

---

## 7. When there is no config to write

- The list is behind a login, a CAPTCHA, or only on LinkedIn → say it's out of scope and suggest marking the source `manual` on the Sources board.
- The only JSON endpoint needs `Authorization` or a session cookie, and the page has no usable markup → `browser` is still possible if the jobs render without signing in; otherwise `manual`.
- The jobs are on a third-party host that isn't on the known list (for example a niche job board) → don't write a config for that host. Say which host it is: the source's URL in Job Radar may need to point there, or the host needs adding to the list in code.
- The evidence doesn't contain the job list → ask for the specific thing to copy (View Source of the list, the Network request and its response, or outerHTML).
