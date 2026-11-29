import type { DigestCandidate, DigestModel } from "@job-radar/core";
import { escapeHtml } from "./escape";

/** Telegram allows 4,096 characters per message; stay well below it. */
export const MAX_MESSAGE_CHARS = 3800;

export interface DigestMessage {
  text: string;
  /** Jobs to mark notified once this message is delivered. */
  jobIds: string[];
}

interface Line {
  text: string;
  jobId?: string;
}

/** A block that should stay in one message if it fits (a company, a section). */
type Segment = Line[];

const link = (url: string, text: string) => `<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "Medium (40-100)" → "Medium". */
const shortSize = (size: string) => size.replace(/\s*\(.*\)\s*$/, "").trim();

function jobLine(j: DigestCandidate): Line {
  const parts = [link(j.url, j.title)];
  if (j.location) parts.push(` — ${escapeHtml(j.location)}`);
  if (j.score !== null) parts.push(` · ${j.score}`);
  return { text: `• ${parts.join("")}`, jobId: j.id };
}

function summary(m: DigestModel): string {
  const parts: string[] = [];
  if (m.counts.matches) parts.push(plural(m.counts.matches, "new match", "new matches"));
  if (m.counts.toCheck) parts.push(`${m.counts.toCheck} to check`);
  if (m.counts.broken) parts.push(plural(m.counts.broken, "source broken", "sources broken"));
  return parts.length ? parts.join(" · ") : "Nothing new";
}

function segments(m: DigestModel, appUrl: string): { body: Segment[]; footer: Segment } {
  const body: Segment[] = [[{ text: `<b>Job Radar · ${escapeHtml(m.dateLabel)}</b>` }, { text: summary(m) }]];

  m.groups.forEach((g, i) => {
    const head = [`<b>${escapeHtml(g.company)}</b>`];
    if (g.interest) head.push(escapeHtml(g.interest));
    if (g.size) head.push(escapeHtml(shortSize(g.size)));
    // Sections start with a blank line; companies within the list don't.
    body.push([...(i === 0 ? [{ text: "" }] : []), { text: head.join(" · ") }, ...g.jobs.map(jobLine)]);
  });

  if (m.review.length) {
    body.push([
      { text: "" },
      { text: "<b>Check location</b>" },
      ...m.review.map((j) => {
        const loc = j.location ? ` — ${escapeHtml(j.location)}` : "";
        return { text: `• ${escapeHtml(j.companyName)} — ${link(j.url, j.title)}${loc}`, jobId: j.id };
      }),
    ]);
  }

  const base = appUrl.replace(/\/+$/, "");
  if (m.broken.length || m.weekly) {
    const weekly = m.weekly
      ? [
          {
            text: `• Weekly: ${[
              m.weekly.unconfigured ? `${m.weekly.unconfigured} unconfigured` : "",
              m.weekly.manual ? `${m.weekly.manual} manual` : "",
            ]
              .filter(Boolean)
              .join(" · ")} ${m.weekly.unconfigured + m.weekly.manual === 1 ? "source" : "sources"} — ${link(`${base}/sources#s-unconfigured`, "review")}`,
          },
        ]
      : [];
    body.push([
      { text: "" },
      { text: "<b>Needs attention</b>" },
      ...m.broken.map((b) => ({ text: `• ${escapeHtml(b.ownerName)} — broken${b.error ? ` (${escapeHtml(b.error.slice(0, 120))})` : ""}` })),
      ...weekly,
    ]);
  }

  const foot: string[] = [];
  if (m.lowerScored.count) foot.push(`+${m.lowerScored.count} lower-scored`);
  foot.push(link(`${base}/inbox`, "Open inbox"));
  if (m.broken.length) foot.push(link(`${base}/sources?status=broken`, "Sources"));
  const footer: Segment = [{ text: "" }, { text: foot.join(" · ") }];
  return { body, footer };
}

const segText = (s: Segment) => s.map((l) => l.text).join("\n");

/** Split a segment that alone exceeds the limit at line boundaries. */
function splitSegment(s: Segment, max: number): Segment[] {
  const out: Segment[] = [];
  let cur: Segment = [];
  let len = 0;
  for (const line of s) {
    const add = line.text.length + (cur.length ? 1 : 0);
    if (cur.length && len + add > max) {
      out.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(line);
    len += line.text.length + (cur.length > 1 ? 1 : 0);
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Render the digest as Telegram HTML messages of at most `max` characters, split at company
 * (segment) boundaries. Each message carries the ids of the jobs it lists; the last one also
 * carries the lower-scored ids, which are counted in the footer but not listed.
 */
export function renderDigest(m: DigestModel, opts: { appUrl: string; max?: number }): DigestMessage[] {
  const max = opts.max ?? MAX_MESSAGE_CHARS;
  const { body, footer } = segments(m, opts.appUrl);
  const all = [...body, footer].flatMap((s) => (segText(s).length > max ? splitSegment(s, max) : [s]));

  const chunks: Segment[][] = [];
  let cur: Segment[] = [];
  let len = 0;
  for (const s of all) {
    const add = segText(s).length + (cur.length ? 1 : 0);
    if (cur.length && len + add > max) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(s);
    len += segText(s).length + (cur.length > 1 ? 1 : 0);
  }
  if (cur.length) chunks.push(cur);

  const messages = chunks.map((c) => ({
    text: c.map(segText).join("\n").trim(),
    jobIds: c.flatMap((s) => s.flatMap((l) => (l.jobId ? [l.jobId] : []))),
  }));
  messages[messages.length - 1]!.jobIds.push(...m.lowerScored.jobIds);
  return messages;
}

/** Drop credentials from URLs (`postgres://user:pass@host`) and Telegram bot tokens. */
export function redactSecrets(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1***@").replace(/\bbot\d+:[\w-]+/g, "bot<token>");
}

/** Short alert for a failed run. Secrets are redacted; the error is cut to 300 chars. */
export function renderFailure(input: { error: string; runUrl?: string; appUrl?: string }): string {
  const error = redactSecrets(input.error).replace(/\s+/g, " ").trim().slice(0, 300);
  const lines = ["<b>Job Radar · scan failed</b>", escapeHtml(error)];
  const links: string[] = [];
  if (input.runUrl) links.push(link(input.runUrl, "GitHub run"));
  if (input.appUrl) links.push(link(`${input.appUrl.replace(/\/+$/, "")}/runs`, "Runs"));
  if (links.length) lines.push(links.join(" · "));
  return lines.join("\n");
}
