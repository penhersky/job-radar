/** Digest model (docs/pipeline.md step 11). Pure; rendered to Telegram HTML by packages/notify. */

export interface DigestCandidate {
  id: string;
  companyName: string;
  companyId: string | null;
  interest: string | null;
  size: string | null;
  title: string;
  url: string;
  location: string | null;
  filter: "pass" | "review";
  score: number | null;
  firstSeenAt: Date;
}

export interface DigestBrokenSource {
  sourceId: string;
  ownerName: string;
  error: string | null;
}

export interface DigestInput {
  candidates: readonly DigestCandidate[];
  /** Sources that turned `broken` in this run. */
  newlyBroken: readonly DigestBrokenSource[];
  now: Date;
  timezone: string;
  /** Interest values, highest first; values not listed come last. */
  interestOrder: readonly string[];
  scoring: { enabled: boolean; minScoreToNotify: number };
}

export interface DigestGroup {
  company: string;
  interest: string | null;
  size: string | null;
  jobs: DigestCandidate[];
}

export interface DigestModel {
  /** e.g. "27 Nov", in `timezone`. */
  dateLabel: string;
  counts: { matches: number; toCheck: number; broken: number };
  groups: DigestGroup[];
  /** `filter = review` jobs ("Check location"). */
  review: DigestCandidate[];
  broken: DigestBrokenSource[];
  /** Below `minScoreToNotify`; not listed, but marked notified with the digest. */
  lowerScored: { count: number; jobIds: string[] };
  /** Nothing new and nothing broke. */
  isEmpty: boolean;
}

const byScoreThenSeen = (a: DigestCandidate, b: DigestCandidate) =>
  (b.score ?? -1) - (a.score ?? -1) || a.firstSeenAt.getTime() - b.firstSeenAt.getTime() || a.title.localeCompare(b.title);

export function formatDigestDate(now: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: timezone }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(now);
  }
}

export function buildDigest(input: DigestInput): DigestModel {
  const { scoring } = input;
  const rank = (interest: string | null) => {
    const i = interest ? input.interestOrder.indexOf(interest) : -1;
    return i === -1 ? input.interestOrder.length : i;
  };

  const lowerScored: string[] = [];
  const review: DigestCandidate[] = [];
  const grouped = new Map<string, DigestGroup>();
  for (const c of input.candidates) {
    if (c.filter === "review") {
      review.push(c);
      continue;
    }
    if (scoring.enabled && c.score !== null && c.score < scoring.minScoreToNotify) {
      lowerScored.push(c.id);
      continue;
    }
    const key = c.companyId ?? `name:${c.companyName.toLowerCase()}`;
    let g = grouped.get(key);
    if (!g) grouped.set(key, (g = { company: c.companyName, interest: c.interest, size: c.size, jobs: [] }));
    g.jobs.push(c);
  }

  const groups = [...grouped.values()];
  for (const g of groups) g.jobs.sort(byScoreThenSeen);
  const best = (g: DigestGroup) => g.jobs[0]?.score ?? -1;
  groups.sort((a, b) => rank(a.interest) - rank(b.interest) || best(b) - best(a) || a.company.localeCompare(b.company));
  review.sort((a, b) => rank(a.interest) - rank(b.interest) || a.companyName.localeCompare(b.companyName) || byScoreThenSeen(a, b));

  const matches = groups.reduce((n, g) => n + g.jobs.length, 0);
  return {
    dateLabel: formatDigestDate(input.now, input.timezone),
    counts: { matches, toCheck: review.length, broken: input.newlyBroken.length },
    groups,
    review,
    broken: [...input.newlyBroken],
    lowerScored: { count: lowerScored.length, jobIds: lowerScored },
    isEmpty: matches === 0 && review.length === 0 && input.newlyBroken.length === 0,
  };
}
