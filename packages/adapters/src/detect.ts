import type { AdapterType } from "@job-radar/core";
import { load } from "cheerio";
import { isSourceError } from "./errors";
import type { HttpClient } from "./http/client";
import { getAdapter, runAdapter, type AdapterRegistry, defaultRegistry } from "./registry";
import { silentLogger, type Logger } from "./types";

export interface Detection {
  adapter: AdapterType;
  config: Record<string, string>;
}

export interface DetectResult {
  /** The detected adapter + config, or null. */
  detection: Detection | null;
  /** How it was found. `guess` = a board named after the company answered with jobs. */
  via: "url" | "html" | "link" | "guess" | null;
  /** True when the adapter ran and returned a valid response. Only verified detections are saved. */
  verified: boolean;
  jobCount?: number;
  note: string;
}

// Slugs that are path words, not board names.
const NOT_A_SLUG = new Set(["embed", "api", "v0", "v1", "jobs", "job", "careers", "www", "apply", "posting-api", "job-board", "boards", "en-us", "en", "j", "view", "company"]);
const SLUG = "([A-Za-z0-9][A-Za-z0-9._-]*)";

type Rule = { re: RegExp; build: (m: RegExpMatchArray, url: URL) => Detection | null };

const slugOk = (s: string | undefined): s is string => !!s && !NOT_A_SLUG.has(s.toLowerCase());

/** Step 1: URL patterns (docs/adapters.md → Detection). Matched against `host + path`. */
const URL_RULES: Rule[] = [
  { re: new RegExp(`^api\\.ashbyhq\\.com/posting-api/job-board/${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "ashby", config: { board: m[1] } } : null) },
  { re: new RegExp(`^jobs\\.ashbyhq\\.com/${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "ashby", config: { board: m[1] } } : null) },
  { re: new RegExp(`^api\\.(eu\\.)?lever\\.co/v0/postings/${SLUG}`, "i"), build: (m) => (slugOk(m[2]) ? { adapter: "lever", config: { site: m[2], region: m[1] ? "eu" : "global" } } : null) },
  { re: new RegExp(`^jobs\\.(eu\\.)?lever\\.co/${SLUG}`, "i"), build: (m) => (slugOk(m[2]) ? { adapter: "lever", config: { site: m[2], region: m[1] ? "eu" : "global" } } : null) },
  { re: new RegExp(`^boards-api\\.greenhouse\\.io/v1/boards/${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "greenhouse", config: { token: m[1], region: "global" } } : null) },
  {
    re: /^(?:job-)?boards(\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?/i,
    build: (m, url) => {
      const token = url.searchParams.get("for");
      return slugOk(token ?? undefined) ? { adapter: "greenhouse", config: { token: token!, region: m[1] ? "eu" : "global" } } : null;
    },
  },
  { re: new RegExp(`^(?:job-)?boards(\\.eu)?\\.greenhouse\\.io/${SLUG}`, "i"), build: (m) => (slugOk(m[2]) ? { adapter: "greenhouse", config: { token: m[2], region: m[1] ? "eu" : "global" } } : null) },
  { re: new RegExp(`^apply\\.workable\\.com/(?:api/v\\d/(?:widget/)?accounts/)?${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "workable", config: { account: m[1] } } : null) },
  {
    re: /^([a-z0-9-]+)\.wd(\d+)\.myworkdayjobs\.com\/(?:wday\/cxs\/[a-z0-9_-]+\/)?(?:[a-z]{2}-[a-z]{2}\/)?([A-Za-z0-9_-]+)/i,
    build: (m) => (slugOk(m[3]) ? { adapter: "workday", config: { origin: `https://${m[1]!.toLowerCase()}.wd${m[2]}.myworkdayjobs.com`, tenant: m[1]!.toLowerCase(), site: m[3] } } : null),
  },
  { re: new RegExp(`^(?:careers|jobs)\\.smartrecruiters\\.com/${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "smartrecruiters", config: { companyId: m[1] } } : null) },
  { re: new RegExp(`^ats\\.rippling\\.com/${SLUG}`, "i"), build: (m) => (slugOk(m[1]) ? { adapter: "rippling", config: { slug: m[1] } } : null) },
  { re: /^([a-z0-9-]+)\.recruitee\.com(?:\/|$)/i, build: (m) => (slugOk(m[1]) ? { adapter: "recruitee", config: { company: m[1]!.toLowerCase() } } : null) },
  { re: /^([a-z0-9-]+)\.workable\.com(?:\/|$)/i, build: (m) => (slugOk(m[1]) && m[1] !== "apply" ? { adapter: "workable", config: { account: m[1]! } } : null) },
];

/** Step 1: detect from a URL alone. Job-specific suffixes and query strings are ignored. */
export function detectFromUrl(raw: string): Detection | null {
  let url: URL;
  try {
    url = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
  } catch {
    return null;
  }
  const target = `${url.host}${url.pathname}`;
  for (const rule of URL_RULES) {
    const m = target.match(rule.re);
    if (m) {
      const d = rule.build(m, url);
      if (d) return d;
    }
  }
  return null;
}

const ABSOLUTE_URL = /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'<>\\)`]*/gi;
const GH_BOARD_TOKEN = /Grnhse\.Settings\.boardToken\s*=\s*["']([A-Za-z0-9_-]+)["']/;

const key = (d: Detection) => `${d.adapter}:${JSON.stringify(d.config)}`;

/** Step 2: ATS markers inside HTML (src/href attributes, inline scripts, iframes). Most frequent first. */
export function detectFromHtml(html: string): Detection[] {
  const counts = new Map<string, { d: Detection; n: number; first: number }>();
  const add = (d: Detection | null, pos: number) => {
    if (!d) return;
    const k = key(d);
    const e = counts.get(k);
    if (e) e.n++;
    else counts.set(k, { d, n: 1, first: pos });
  };
  for (const m of html.matchAll(ABSOLUTE_URL)) add(detectFromUrl(m[0].replace(/&amp;/g, "&")), m.index ?? 0);
  const gh = html.match(GH_BOARD_TOKEN);
  if (gh) add({ adapter: "greenhouse", config: { token: gh[1]!, region: "global" } }, gh.index ?? 0);
  return [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first).map((e) => e.d);
}

const CAREER_LINK = /careers?|jobs|open[ -](roles|positions)|join[ -]us|vacanc/i;

/** Registrable-domain approximation: last two labels (three for common 2nd-level TLDs like co.uk). */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  const twoLevel = parts.length > 2 && /^(co|com|org|net|ac|gov)$/.test(parts[parts.length - 2]!);
  return parts.slice(twoLevel ? -3 : -2).join(".");
}

/** Up to `max` same-site links whose text or href looks like a careers page. */
export function careerLinks(html: string, pageUrl: string, max = 3): string[] {
  const $ = load(html);
  const base = new URL(pageUrl);
  const out: string[] = [];
  $("a[href]").each((_, el) => {
    if (out.length >= max) return false;
    const href = $(el).attr("href") ?? "";
    const text = $(el).text().trim();
    if (!CAREER_LINK.test(href) && !CAREER_LINK.test(text)) return;
    let abs: URL;
    try {
      abs = new URL(href, base);
    } catch {
      return;
    }
    if (!/^https?:$/.test(abs.protocol) || siteOf(abs.host) !== siteOf(base.host)) return;
    abs.hash = "";
    if (abs.href !== base.href && !out.includes(abs.href)) out.push(abs.href);
  });
  return out;
}

/** ATSs whose public board name is often just the company's name (step 2c). */
const GUESSABLE: { adapter: AdapterType; config: (slug: string) => Record<string, string> }[] = [
  { adapter: "ashby", config: (slug) => ({ board: slug }) },
  { adapter: "lever", config: (slug) => ({ site: slug, region: "global" }) },
  { adapter: "greenhouse", config: (slug) => ({ token: slug, region: "global" }) },
];

const GENERIC_LABELS = new Set(["careers", "jobs", "career", "apply", "recruiting", "work", "join", "hiring", "about"]);
/** Job platforms: their domain says nothing about the company's own board name. */
const PLATFORM_LABELS = new Set([
  "wellfound", "linkedin", "workable", "indeed", "glassdoor", "paylocity", "bamboohr", "pinpointhq", "ashbyhq", "lever",
  "greenhouse", "myworkdayjobs", "smartrecruiters", "recruitee", "rippling", "teamtailor", "personio", "breezy", "jobvite",
  "icims", "factorial", "teambase", "jobgether", "workatastartup", "ycombinator", "osrecruit",
]);

/**
 * Board-name candidates: the site's main domain label and the company name without spaces/dashes,
 * e.g. ("ElevenLabs", "https://elevenlabs.io/careers") → ["elevenlabs"]; ("Raya", "https://rayatheapp.com") → ["rayatheapp", "raya"].
 */
export function slugCandidates(ownerName: string | undefined, url: string): string[] {
  const out: string[] = [];
  try {
    const label = siteOf(new URL(url).host).split(".")[0] ?? "";
    if (label && !GENERIC_LABELS.has(label) && !PLATFORM_LABELS.has(label)) out.push(label);
  } catch {
    // ignore bad URLs
  }
  if (ownerName) {
    const compact = ownerName
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/\b(inc|ltd|llc|gmbh|corp|corporation)\b\.?/g, "")
      .replace(/[^a-z0-9]/g, "");
    if (compact) out.push(compact);
  }
  return [...new Set(out)].filter((s) => s.length >= 3);
}

export interface DetectDeps {
  http: HttpClient;
  /** Company/agency name, for board-name guessing (step 2c). */
  ownerName?: string;
  /** Try `<name>` boards on Ashby/Lever/Greenhouse when the page shows no markers (default true). */
  guess?: boolean;
  log?: Logger;
  signal?: AbortSignal;
  searchTerms?: readonly string[];
  maxJobs?: number;
  registry?: AdapterRegistry;
  /** Run the adapter to confirm (default true). */
  verify?: boolean;
}

/**
 * Full detection: URL patterns → HTML markers → one level of career links → verify.
 * Never throws for network problems; they end up in `note`.
 */
export async function detectSource(url: string, deps: DetectDeps): Promise<DetectResult> {
  const log = deps.log ?? silentLogger;
  const registry = deps.registry ?? defaultRegistry;

  const direct = detectFromUrl(url);
  if (direct) return verify(direct, "url");

  let html: string | null = null;
  let pageNote = "no ATS markers found";
  try {
    html = await deps.http.getText(url, { signal: deps.signal, headers: { Accept: "text/html,*/*;q=0.8" } });
  } catch (e) {
    pageNote = `could not load page: ${(e as Error).message}`;
  }

  if (html !== null) {
    const fromPage = detectFromHtml(html);
    if (fromPage.length) {
      const r = await verify(fromPage[0]!, "html", fromPage.slice(1));
      if (r.verified || !getAdapter(r.detection!.adapter, registry)) return r;
      pageNote = r.note; // marker found but its board failed; fall through to guessing
    } else {
      for (const link of careerLinks(html, url)) {
        try {
          const sub = await deps.http.getText(link, { signal: deps.signal, headers: { Accept: "text/html,*/*;q=0.8" } });
          const found = detectFromHtml(sub);
          if (found.length) return verify(found[0]!, "link", found.slice(1), link);
        } catch (e) {
          log.debug({ link, err: (e as Error).message }, "career link failed");
        }
      }
    }
  }

  // Step 2c: JS-rendered pages hide the ATS; try boards named after the company.
  if (deps.guess !== false && deps.verify !== false) {
    for (const slug of slugCandidates(deps.ownerName, url)) {
      for (const g of GUESSABLE) {
        if (!getAdapter(g.adapter, registry)) continue;
        const r = await verify({ adapter: g.adapter, config: g.config(slug) }, "guess");
        if (r.verified && (r.jobCount ?? 0) > 0) return { ...r, note: `${r.note} (guessed board name "${slug}"; please confirm it's this company)` };
      }
    }
  }
  return { detection: null, via: null, verified: false, note: pageNote };

  async function verify(d: Detection, via: DetectResult["via"], others: Detection[] = [], from?: string): Promise<DetectResult> {
    const where = from ? ` (via ${from})` : "";
    const alt = others.length ? `; also saw ${others.map((o) => o.adapter).join(", ")}` : "";
    if (deps.verify === false) return { detection: d, via, verified: false, note: `found ${d.adapter}${where}, not verified${alt}` };
    if (!getAdapter(d.adapter, registry)) {
      return { detection: d, via, verified: false, note: `${d.adapter} detected${where}; adapter arrives in M4${alt}` };
    }
    try {
      const jobs = await runAdapter(
        d.adapter,
        d.config,
        {
          http: deps.http,
          log,
          signal: deps.signal ?? AbortSignal.timeout(30_000),
          searchTerms: deps.searchTerms ?? [],
          maxJobs: deps.maxJobs ?? 2000,
        },
        registry,
      );
      return { detection: d, via, verified: true, jobCount: jobs.length, note: `${d.adapter} ${Object.values(d.config)[0]}: ${jobs.length} jobs${where}${alt}` };
    } catch (e) {
      const kind = isSourceError(e) ? e.kind : "error";
      return { detection: d, via, verified: false, note: `${d.adapter} found${where} but verify failed (${kind}: ${(e as Error).message})${alt}` };
    }
  }
}
