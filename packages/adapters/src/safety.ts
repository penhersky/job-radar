import { getDomain } from "tldts";
import type { AdapterType } from "@job-radar/core";

export interface ConfigIssue {
  path: string;
  message: string;
}

/** ATS / job-board hosts a generic config may call even when the source URL is elsewhere. */
export const KNOWN_JOB_HOSTS = [
  "ashbyhq.com",
  "lever.co",
  "greenhouse.io",
  "workable.com",
  "myworkdayjobs.com",
  "myworkdaysite.com",
  "smartrecruiters.com",
  "recruitee.com",
  "rippling.com",
  "teamtailor.com",
  "personio.de",
  "personio.com",
  "bamboohr.com",
  "breezy.hr",
  "factorial.com",
  "pinpointhq.com",
  "jobvite.com",
  "icims.com",
] as const;

/** Header names that carry credentials (compared case-insensitively). */
const AUTH_HEADER = /^(cookie|set-cookie|authorization|proxy-authorization)$|api[-_]?key|token|secret|session|auth/i;

/** ATS adapters take a board slug, never a URL; keep it a plain slug so it can't steer the request. */
const ATS_SLUG_FIELDS: Partial<Record<AdapterType, string[]>> = {
  ashby: ["board"],
  lever: ["site"],
  greenhouse: ["token"],
  workable: ["account"],
  smartrecruiters: ["companyId"],
  recruitee: ["company"],
  workday: ["tenant", "site"],
  rippling: ["slug"],
};

/** Workday configs carry the board origin; it must be a Workday host, nothing else. */
const WORKDAY_ORIGIN = /^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/?$/i;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** IP literals and local/private names (not resolved: DNS rebinding isn't covered). */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return IPV4.test(host) || host.includes(":") || host.startsWith("[") || PRIVATE_HOST.test(host);
}

function hostProblem(raw: string, sourceDomain: string | null): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "not a valid absolute URL";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return `only http(s) URLs are allowed (got ${u.protocol})`;
  if (u.username || u.password) return "URLs must not contain credentials";
  const host = u.hostname.toLowerCase();
  if (IPV4.test(host) || host.includes(":") || host.startsWith("[")) return "IP-address hosts are not allowed";
  if (PRIVATE_HOST.test(host)) return `private host "${host}" is not allowed`;
  const domain = getDomain(host);
  if (!domain) return `"${host}" is not a public domain`;
  if (sourceDomain && domain === sourceDomain) return null;
  if ((KNOWN_JOB_HOSTS as readonly string[]).includes(domain)) return null;
  return sourceDomain
    ? `host "${host}" is not on the source's domain (${sourceDomain}) or a known job-board host`
    : `host "${host}" is not a known job-board host (the source has no URL to compare with)`;
}

const isUrlKey = (key: string) => /(^|[a-z])url$/i.test(key) || key === "href";

/**
 * Safety checks for any adapter config (docs/adapters.md → Safety for generic configs):
 * every URL must be http(s), public, and on the source's registrable domain or a known job-board
 * host; no credential headers; ATS slugs must be plain slugs.
 */
export function checkConfigSafety(adapter: AdapterType, config: unknown, sourceUrl: string | null | undefined): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  let sourceDomain: string | null = null;
  if (sourceUrl) {
    try {
      sourceDomain = getDomain(new URL(sourceUrl).hostname);
    } catch {
      sourceDomain = null;
    }
  }

  const walk = (value: unknown, path: string[]) => {
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, [...path, String(i)]));
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      const p = [...path, key];
      if (key.toLowerCase() === "headers" && v && typeof v === "object" && !Array.isArray(v)) {
        for (const name of Object.keys(v as Record<string, unknown>)) {
          if (AUTH_HEADER.test(name)) issues.push({ path: [...p, name].join("."), message: `credential header "${name}" is not allowed` });
        }
        continue;
      }
      if (typeof v === "string" && isUrlKey(key)) {
        // A json config's fields.url is a dot path ("absoluteUrl") unless it's a template ("https://…/{slug}").
        if (p.length === 2 && p[0] === "fields" && key === "url" && !/^https?:/i.test(v)) continue;
        const problem = hostProblem(v, sourceDomain);
        if (problem) issues.push({ path: p.join("."), message: problem });
        continue;
      }
      walk(v, p);
    }
  };
  walk(config, []);

  for (const field of ATS_SLUG_FIELDS[adapter] ?? []) {
    const v = (config as Record<string, unknown> | null)?.[field];
    if (typeof v === "string" && !SLUG.test(v)) issues.push({ path: field, message: `"${field}" must be a plain board slug (letters, digits, . _ -)` });
  }
  if (adapter === "workday") {
    const origin = (config as Record<string, unknown> | null)?.origin;
    if (typeof origin === "string" && !WORKDAY_ORIGIN.test(origin)) {
      issues.push({ path: "origin", message: "\"origin\" must be https://{tenant}.wd{N}.myworkdayjobs.com" });
    }
  }
  return issues;
}
