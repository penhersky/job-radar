// Pure helpers for the Settings filters form: profile ⇄ editable draft, per-line regex errors,
// server issue paths → fields, and readable filter reasons for the "Try it" box. Browser-safe.
import { RegexSource, type Profile } from "@job-radar/config";

export const LIST_FIELDS = [
  { key: "titleInclude", path: ["filters", "titles", "include"], label: "Title must match", regex: true, help: "One regex per line (case-insensitive). At least one." },
  { key: "titleExclude", path: ["filters", "titles", "exclude"], label: "Title must not match", regex: true, help: "Checked first: a match rejects the job." },
  { key: "searchTerms", path: ["filters", "titles", "searchTerms"], label: "Search terms", regex: false, help: "Plain words for boards that need a search (Workday)." },
  { key: "locationAccept", path: ["filters", "location", "accept"], label: "Location accept", regex: true, help: "A match passes the job." },
  { key: "locationReject", path: ["filters", "location", "reject"], label: "Location reject", regex: true, help: "A match rejects the job." },
  { key: "restrictedRegions", path: ["filters", "location", "restrictedRegions"], label: "Remote, but restricted to", regex: true, help: "Remote jobs limited to these regions go to review." },
  { key: "allowCities", path: ["filters", "location", "allowCities"], label: "Allowed cities (on-site / hybrid)", regex: false, help: "One per line." },
  { key: "skipInterestLevels", path: ["skipInterestLevels"], label: "Skip companies with interest", regex: false, help: "Interest values whose companies aren't scanned." },
] as const;

export type ListKey = (typeof LIST_FIELDS)[number]["key"];

export interface FiltersDraft {
  lists: Record<ListKey, string>;
  scoringEnabled: boolean;
  minScoreToNotify: string;
  maxCallsPerRun: string;
  notifyEnabled: boolean;
  notifyWhenEmpty: boolean;
}

const getPath = (obj: unknown, path: readonly string[]): unknown => path.reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);

function setPath(obj: Record<string, unknown>, path: readonly string[], value: unknown) {
  let o = obj;
  for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[path.at(-1)!] = value;
}

export const toLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export function draftFromProfile(p: Profile): FiltersDraft {
  const lists = Object.fromEntries(LIST_FIELDS.map((f) => [f.key, ((getPath(p, f.path) as string[] | undefined) ?? []).join("\n")])) as Record<ListKey, string>;
  return {
    lists,
    scoringEnabled: p.scoring.enabled,
    minScoreToNotify: String(p.scoring.minScoreToNotify),
    maxCallsPerRun: String(p.scoring.maxCallsPerRun),
    notifyEnabled: p.notify.enabled,
    notifyWhenEmpty: p.notify.notifyWhenEmpty,
  };
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** The draft applied on top of the saved profile; fields the form doesn't show are kept. */
export function profileFromDraft(base: Profile, d: FiltersDraft): Profile {
  const p = structuredClone(base) as unknown as Record<string, unknown>;
  for (const f of LIST_FIELDS) setPath(p, f.path, toLines(d.lists[f.key]));
  const out = p as unknown as Profile;
  out.scoring = { ...out.scoring, enabled: d.scoringEnabled, minScoreToNotify: num(d.minScoreToNotify), maxCallsPerRun: num(d.maxCallsPerRun) };
  out.notify = { ...out.notify, enabled: d.notifyEnabled, notifyWhenEmpty: d.notifyWhenEmpty };
  return out;
}

/** "line 3: invalid regex: …" for every bad line of a regex list. */
export function regexLineErrors(text: string): string[] {
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const r = RegexSource.safeParse(line);
    if (!r.success) errors.push(`line ${i + 1}: ${r.error.issues[0]?.message ?? "invalid"}`);
  });
  return errors;
}

const SCALAR_FIELDS: Record<string, keyof FiltersDraft> = {
  "scoring.minScoreToNotify": "minScoreToNotify",
  "scoring.maxCallsPerRun": "maxCallsPerRun",
};

/**
 * zod issues (`{ path: "filters.titles.include.2", message }`) → field errors. List items map to
 * their field with the line number among the non-empty lines; anything unknown goes to `form`.
 */
export function issuesToFieldErrors(issues: readonly { path: string; message: string }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (k: string, m: string) => (out[k] ??= []).push(m);
  for (const i of issues) {
    const list = LIST_FIELDS.find((f) => i.path === f.path.join(".") || i.path.startsWith(`${f.path.join(".")}.`));
    if (list) {
      const rest = i.path.slice(list.path.join(".").length + 1);
      add(list.key, rest ? `item ${Number(rest) + 1}: ${i.message}` : i.message);
    } else if (SCALAR_FIELDS[i.path]) add(SCALAR_FIELDS[i.path]!, i.message);
    else add("form", i.path ? `${i.path}: ${i.message}` : i.message);
  }
  return out;
}

/** Readable text for a core `filterJob` reason code. */
export function explainReason(reason: string): string {
  const [code, ...rest] = reason.split(":");
  const arg = rest.join(":");
  switch (code) {
    case "title-excluded":
      return `Title matches the exclude pattern /${arg}/`;
    case "title-not-matching":
      return "Title matches none of the include patterns";
    case "title":
      return `Title matches /${arg}/`;
    case "location-rejected":
      return `Location matches the reject pattern /${arg}/`;
    case "remote-restricted":
      return `Remote, but restricted to “${arg}”: check it`;
    case "remote":
      return "Remote";
    case "location-accepted":
      return `Location matches /${arg}/`;
    case "city":
      return `Allowed city /${arg}/`;
    case "onsite-not-allowed":
      return `On-site or hybrid outside the allowed cities (${arg})`;
    case "location-unclear":
      return `Location unclear (“${arg}”): check it`;
    case "location-missing":
      return "No location: check it";
    default:
      return reason;
  }
}
