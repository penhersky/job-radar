import { normalizeTitle, tryNormalizeUrl } from "./normalize";

export interface AppliedJobRef {
  id: string;
  url: string;
  companyName: string;
  title: string;
}

export interface AppliedApplicationRef {
  id: string;
  /** Normalized on import, but normalized again here to be safe. */
  jobLink: string | null;
  companyName: string;
  position: string;
  /** Already linked job, if any. */
  jobId: string | null;
}

export interface AppliedMatch {
  jobId: string;
  /** Application to link (`applications.job_id`), or null when the matching ones are linked already. */
  applicationId: string | null;
}

/** Apply-form pages (`…/<id>/apply`, `…/<id>/application`) point at the same posting. */
const APPLY_SUFFIX = /\/(apply|application)$/i;

export function appliedLinkKey(url: string | null | undefined): string | null {
  const n = tryNormalizeUrl(url ?? undefined);
  return n ? n.replace(APPLY_SUFFIX, "").toLowerCase() : null;
}

export function appliedNameKey(companyName: string, title: string): string {
  return `${companyName.trim().toLowerCase()}|${normalizeTitle(title).toLowerCase()}`;
}

/**
 * Applied matching (docs/pipeline.md step 9): a job counts as applied when an application has the
 * same normalized link, or the same company and title. Each job links at most one application
 * (`applications.job_id` is unique) and an application already linked elsewhere isn't relinked.
 */
export function matchApplied(jobs: readonly AppliedJobRef[], apps: readonly AppliedApplicationRef[]): AppliedMatch[] {
  const byLink = new Map<string, AppliedApplicationRef[]>();
  const byName = new Map<string, AppliedApplicationRef[]>();
  const add = (m: Map<string, AppliedApplicationRef[]>, k: string, a: AppliedApplicationRef) => {
    const list = m.get(k);
    if (list) list.push(a);
    else m.set(k, [a]);
  };
  for (const a of apps) {
    const link = appliedLinkKey(a.jobLink);
    if (link) add(byLink, link, a);
    add(byName, appliedNameKey(a.companyName, a.position), a);
  }

  const linkedApps = new Set(apps.filter((a) => a.jobId).map((a) => a.id));
  const out: AppliedMatch[] = [];
  for (const job of jobs) {
    const link = appliedLinkKey(job.url);
    const candidates = [...((link && byLink.get(link)) || []), ...(byName.get(appliedNameKey(job.companyName, job.title)) ?? [])];
    if (candidates.length === 0) continue;
    const free = candidates.find((a) => !a.jobId && !linkedApps.has(a.id));
    if (free) linkedApps.add(free.id);
    out.push({ jobId: job.id, applicationId: free?.id ?? null });
  }
  return out;
}
