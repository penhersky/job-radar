import type { Workplace } from "./types";

/** Same shape as `settings.profile.filters` (ProfileSchema in packages/config). */
export interface FilterSettings {
  titles: { include: readonly string[]; exclude: readonly string[]; searchTerms?: readonly string[] };
  location: {
    accept: readonly string[];
    reject: readonly string[];
    restrictedRegions: readonly string[];
    allowCities: readonly string[];
  };
}

export type FilterResult = "pass" | "review" | "reject";

export interface FilterOutcome {
  result: FilterResult;
  reasons: string[];
}

export interface FilterableJob {
  title: string;
  location?: string | null;
  workplace: Workplace;
}

interface Pattern {
  source: string;
  re: RegExp;
}

export interface CompiledFilters {
  include: Pattern[];
  exclude: Pattern[];
  accept: Pattern[];
  reject: Pattern[];
  restricted: Pattern[];
  cities: Pattern[];
}

const compile = (sources: readonly string[]): Pattern[] => sources.map((source) => ({ source, re: new RegExp(source, "i") }));

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Compile once per run (or once per keystroke in the Settings "Try it" box). Throws on an invalid regex. */
export function compileFilters(f: FilterSettings): CompiledFilters {
  return {
    include: compile(f.titles.include),
    exclude: compile(f.titles.exclude),
    accept: compile(f.location.accept),
    reject: compile(f.location.reject),
    restricted: compile(f.location.restrictedRegions),
    cities: f.location.allowCities.map((city) => ({
      source: city,
      re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(city)}(?![\\p{L}\\p{N}])`, "iu"),
    })),
  };
}

const RE_REMOTE_TEXT = /\bremote\b/i;
const RE_ONSITE_OR_HYBRID_TEXT = /\b(hybrid|on-?site|in-?office)\b/i;

const first = (patterns: Pattern[], text: string) => patterns.find((p) => p.re.test(text));

/**
 * Rule filter (docs/filtering-scoring.md §1). The first reject wins.
 * Order: title exclude → title include → location reject → region-restricted remote → accept →
 * onsite/hybrid city → review.
 */
export function filterJob(job: FilterableJob, f: CompiledFilters): FilterOutcome {
  const title = job.title;
  const loc = job.location?.trim() ?? "";

  // 1. title exclude
  const excluded = first(f.exclude, title);
  if (excluded) return { result: "reject", reasons: [`title-excluded:${excluded.source}`] };

  // 2. title include
  const included = first(f.include, title);
  if (!included) return { result: "reject", reasons: ["title-not-matching"] };
  const reasons = [`title:${included.source}`];

  // 3. location reject (location or title)
  const rejected = first(f.reject, loc) ?? first(f.reject, title);
  if (rejected) return { result: "reject", reasons: [...reasons, `location-rejected:${rejected.source}`] };

  const isRemote = job.workplace === "remote" || RE_REMOTE_TEXT.test(loc);

  // 4. region-restricted remote (before accept, so "Remote (US)" doesn't pass on "remote").
  // An accept match on the location *without* the word "remote" (Europe, worldwide, Ukraine, …)
  // lifts the restriction: "Remote, US or Europe" passes.
  if (isRemote && loc) {
    const restricted = f.restricted.map((p) => loc.match(p.re)).find((m) => m !== null);
    if (restricted && !first(f.accept, loc.replace(/\bremote\b/gi, " "))) {
      return { result: "review", reasons: [...reasons, `remote-restricted:${restricted[0].trim()}`] };
    }
  }

  // 5. accept
  if (isRemote) return { result: "pass", reasons: [...reasons, "remote"] };
  const accepted = first(f.accept, loc);
  if (accepted) return { result: "pass", reasons: [...reasons, `location-accepted:${accepted.source}`] };

  // 6. onsite / hybrid: only in allowed cities
  if (job.workplace === "onsite" || job.workplace === "hybrid" || RE_ONSITE_OR_HYBRID_TEXT.test(loc)) {
    const city = first(f.cities, loc);
    if (city) return { result: "pass", reasons: [...reasons, `city:${city.source}`] };
    return { result: "reject", reasons: [...reasons, `onsite-not-allowed:${loc || job.workplace}`] };
  }

  // 7. empty or unknown location
  return { result: "review", reasons: [...reasons, loc ? `location-unclear:${loc}` : "location-missing"] };
}
