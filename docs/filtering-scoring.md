# Filtering and scoring

Two stages: a **rule filter** (free, deterministic, runs on every fetched job; built in M1) and **LLM scoring** (paid, capped, runs only on new jobs that pass the rules; deferred to M6). Until M6, `jobs.score` stays null and every digest candidate counts as "score IS NULL".

## 1. Rule filter (`core/filter.ts`)
Input: a `NormalizedJob` and `profile.filters` (from `settings.profile` in the DB, edited on the Settings page). Output: `{ result: "pass" | "review" | "reject", reasons: string[] }`.

Evaluation order (the first `reject` wins):
1. **Title exclude**: any `titles.exclude` regex matches → `reject` (`title-excluded:<pattern>`).
2. **Title include**: no `titles.include` regex matches → `reject` (`title-not-matching`).
3. **Location reject**: location or title matches `location.reject` → `reject`.
4. **Region-restricted remote**: remote (by `workplace` or by the location text), and the location mentions a region from `location.restrictedRegions` (e.g. US or Canada) **without** also matching a non-generic accept pattern (Europe, EMEA, Ukraine, …) → `review` (`remote-restricted:<match>`). From M6 the LLM reads the description to decide; until then you check it by hand. **This step must run before step 5**, otherwise "Remote (US)" would pass on the word "remote".
5. **Location accept**: `workplace = remote`, **or** the location matches `location.accept` → `pass`.
6. **Onsite or hybrid** in a city from `location.allowCities` → `pass`. Any other onsite or hybrid → `reject`.
7. Everything else (empty or unknown location) → `review`.

Required test cases: "Remote (US)" → `review`; "Remote – US only" → `reject` (step 3); "Remote, US or Europe" → `pass`; "Remote (EMEA)" → `pass`; "Hybrid, Warsaw" → `pass`; "Onsite, Berlin" → `reject`; empty location → `review`.

All regexes are case-insensitive and compiled once. `filter()` is pure and also runs client-side in the Settings "Try it" box. Write table-driven unit tests with at least 30 real titles and locations from the fixtures.

`titles.searchTerms` is a separate list of short words used **only** for server-side search on huge boards (Workday).

## 2. LLM scoring (`packages/ai/src/scorer.ts`), M6 (deferred)
### Input
- `settings.candidate.markdown`: the free-text profile (seeded from `config/candidate.example.md`) (stack, seniority, location and contract constraints, likes and dislikes)
- Job: company, company size and interest (from Companies), title, location, workplace, salary, and `descriptionText` (truncated to 6k characters)

### Output (zod, via AI SDK `generateObject`)
```ts
const ScoreSchema = z.object({
  score: z.number().int().min(0).max(100),
  remoteEligibility: z.enum(["eligible", "not_eligible", "unclear"]),
  seniorityFit: z.enum(["under", "fit", "over"]),
  stackMatch: z.array(z.string()).max(8),
  redFlags: z.array(z.string()).max(5),
  summary: z.string().max(200),
});
```
Post-processing (in code, not left to the model): `not_eligible` → score = min(score, 20). Store the whole object in `jobs.score_detail` and the number in `jobs.score`. The UI shows `summary` and `redFlags`.

### Prompt guidelines
- System: "You evaluate job postings for one specific candidate. Be strict about location and work-authorization limits stated in the posting. Do not guess missing facts; use 'unclear'."
- Give a scoring rubric: 40 points for role and stack fit, 25 for seniority fit, 25 for remote eligibility from Ukraine or as a contractor, and 10 for company and domain preferences from the candidate profile.
- Temperature 0. One job per call: simpler, and safe to retry.

### Limits
- `scoring.maxCallsPerRun` (default 40); 2 calls at a time.
- Log token usage per call and add it to `runs.llm_tokens`.
- On an LLM error, leave `score` empty. Never fail the run because of scoring.

### Missing descriptions
The `html` and `browser` adapters usually return no description. In M6, optionally fetch the job page with a static GET (cheerio text of `main`, `article` or `body`, truncated) **only for jobs about to be scored**. Cap: `scoring.maxCallsPerRun`.
