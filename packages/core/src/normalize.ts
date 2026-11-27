import { sha1Hex } from "./hash";
import type { AdapterType, NormalizedJob, RawJob, Workplace } from "./types";

// ---------- title ----------

/** Gender/diversity markers like "(m/f/d)", "(w/m/d)", "(all genders)", "(gn)". */
const TITLE_NOISE = /\s*[([]\s*(?:(?:[mfwdx]|div)\s*[/|,]\s*)+(?:[mfwdx]|div)\s*[)\]]|\s*[([]\s*(?:all genders?|gn|f\/m\/x|m\/f\/x)\s*[)\]]/gi;

export function normalizeTitle(title: string): string {
  return title.replace(TITLE_NOISE, " ").replace(/\s+/g, " ").trim();
}

// ---------- url ----------

const TRACKING_PARAMS = new Set(["lever-source", "source", "ref", "src", "gh_src"]);

/**
 * Absolute URL, lowercase host, no fragment, no tracking params, no trailing slash.
 * `gh_jid` is dropped only when its value already appears in the path.
 * Throws on non-http(s) or unparsable input.
 */
export function normalizeUrl(raw: string, base?: string): string {
  const u = new URL(raw.trim(), base);
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`not an http(s) URL: ${raw}`);
  }
  const params = new URLSearchParams();
  for (const [k, v] of u.searchParams) {
    const key = k.toLowerCase();
    if (key.startsWith("utm_") || TRACKING_PARAMS.has(key)) continue;
    if (key === "gh_jid" && v && u.pathname.includes(v)) continue;
    params.append(k, v);
  }
  const path = u.pathname.replace(/\/+$/, "");
  const query = params.toString();
  return `${u.protocol}//${u.host.toLowerCase()}${path}${query ? `?${query}` : ""}`;
}

export function tryNormalizeUrl(raw: string | undefined, base?: string): string | null {
  if (!raw) return null;
  try {
    return normalizeUrl(raw, base);
  } catch {
    return null;
  }
}

// ---------- workplace ----------

const RE_HYBRID = /\bhybrid\b/i;
const RE_REMOTE = /\b(remote|anywhere|work from home|wfh|distributed|fully[- ]remote)\b/i;
const RE_ONSITE = /\b(on-?site|in-?office|office[- ]based|in[- ]person)\b/i;

function fromHint(hint: string | undefined): Workplace | null {
  if (!hint) return null;
  const h = hint.toLowerCase().replace(/[\s_-]/g, "");
  if (h === "remote" || h === "fullyremote") return "remote";
  if (h === "hybrid") return "hybrid";
  if (h === "onsite" || h === "inoffice" || h === "office") return "onsite";
  return null;
}

function fromText(text: string | undefined): Workplace | null {
  if (!text) return null;
  if (RE_HYBRID.test(text)) return "hybrid";
  if (RE_REMOTE.test(text)) return "remote";
  if (RE_ONSITE.test(text)) return "onsite";
  return null;
}

/** ATS field → isRemote → location text → title text → unknown. */
export function detectWorkplace(job: Pick<RawJob, "workplaceHint" | "isRemote" | "location" | "title">): Workplace {
  return (
    fromHint(job.workplaceHint) ??
    (job.isRemote === true ? "remote" : null) ??
    fromText(job.location) ??
    fromText(job.title) ??
    "unknown"
  );
}

// ---------- key ----------

export function jobKey(adapter: AdapterType, sourceId: string, externalId: string | undefined, url: string): string {
  const id = externalId?.trim();
  return id ? `${adapter}:${sourceId}:${id}` : `url:${sha1Hex(url).slice(0, 16)}`;
}

// ---------- whole jobs ----------

export interface NormalizeContext {
  sourceId: string;
  adapter: AdapterType;
  /** Company or agency name; used when the adapter doesn't name the hiring company. */
  ownerName: string;
  /** For resolving relative job URLs. */
  baseUrl?: string;
}

export interface NormalizeResult {
  jobs: NormalizedJob[];
  dropped: { title: string; url: string; reason: "invalid-url" | "empty-title" | "duplicate" }[];
}

const MAX_DESCRIPTION = 8000;

export function normalizeJobs(raw: readonly RawJob[], ctx: NormalizeContext): NormalizeResult {
  const jobs: NormalizedJob[] = [];
  const dropped: NormalizeResult["dropped"] = [];
  const seen = new Set<string>();

  for (const r of raw) {
    const title = normalizeTitle(r.title ?? "");
    if (!title) {
      dropped.push({ title: r.title ?? "", url: r.url, reason: "empty-title" });
      continue;
    }
    const url = tryNormalizeUrl(r.url, ctx.baseUrl);
    if (!url) {
      dropped.push({ title, url: r.url, reason: "invalid-url" });
      continue;
    }
    const key = jobKey(ctx.adapter, ctx.sourceId, r.externalId, url);
    if (seen.has(key)) {
      dropped.push({ title, url, reason: "duplicate" });
      continue;
    }
    seen.add(key);

    const { workplaceHint: _hint, ...rest } = r;
    const location = r.location?.replace(/\s+/g, " ").trim() || undefined;
    jobs.push({
      ...rest,
      title,
      url,
      location,
      descriptionText: r.descriptionText?.slice(0, MAX_DESCRIPTION),
      key,
      sourceId: ctx.sourceId,
      companyName: r.company?.trim() || ctx.ownerName,
      workplace: detectWorkplace({ ...r, location }),
    });
  }
  return { jobs, dropped };
}
