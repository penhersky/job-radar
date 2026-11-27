import type { RawJob } from "./types";

export interface ExtractionValidation {
  ok: boolean;
  errors: string[];
  stats: { count: number; validTitles: number; validUrls: number; uniqueUrls: number };
}

export interface ValidateOptions {
  /** setup: a config proposal must find ≥ 1 job. scan: 0 is left to the health rules. */
  mode: "setup" | "scan";
  maxJobs: number;
}

const NAV_TITLE =
  /^(about( us)?|blog|log ?in|sign ?in|sign ?up|privacy( policy)?|cookies?( policy| settings)?|contact( us)?|home|careers?|jobs|all jobs|see all( jobs)?|view all( jobs)?|open positions|apply|learn more|read more)$/i;

const isValidTitle = (t: string | undefined) => {
  const s = (t ?? "").trim();
  return s.length >= 3 && s.length <= 150 && !NAV_TITLE.test(s);
};

const isHttpUrl = (u: string | undefined) => {
  if (!u) return false;
  try {
    const p = new URL(u).protocol;
    return p === "http:" || p === "https:";
  } catch {
    return false;
  }
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Sanity checks on an extractor's output (docs/ai-setup-repair.md → validateExtraction). */
export function validateExtraction(jobs: readonly RawJob[], opts: ValidateOptions): ExtractionValidation {
  const count = jobs.length;
  const validTitles = jobs.filter((j) => isValidTitle(j.title)).length;
  const validUrls = jobs.filter((j) => isHttpUrl(j.url)).length;
  const uniqueUrls = new Set(jobs.map((j) => j.url)).size;
  const stats = { count, validTitles, validUrls, uniqueUrls };
  const errors: string[] = [];

  if (count === 0) {
    if (opts.mode === "setup") errors.push("no jobs found");
    return { ok: errors.length === 0, errors, stats };
  }
  if (count > opts.maxJobs) errors.push(`${count} jobs exceeds maxJobs ${opts.maxJobs}`);
  if (validTitles / count < 0.9) {
    errors.push(`only ${pct(validTitles / count)} of items have a plausible job title (need 90%)`);
  }
  if (validUrls / count < 0.9) errors.push(`only ${pct(validUrls / count)} of items have an http(s) URL (need 90%)`);
  if (uniqueUrls / count < 0.8) errors.push(`only ${pct(uniqueUrls / count)} of URLs are unique (need 80%)`);
  if (count >= 2 && new Set(jobs.map((j) => j.title.trim().toLowerCase())).size === 1) {
    errors.push("all titles are identical");
  }
  return { ok: errors.length === 0, errors, stats };
}
