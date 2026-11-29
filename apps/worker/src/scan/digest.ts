import { buildDigest, isMondayIn, type DigestBrokenSource, type DigestCandidate } from "@job-radar/core";
import type { Profile } from "@job-radar/config";
import { countSourcesByStatus, listDigestCandidates, markJobsNotified, type Db } from "@job-radar/db";
import { renderDigest, type DigestMessage, type Notifier } from "@job-radar/notify";
import type { Logger } from "@job-radar/adapters";

export interface DigestOutcome {
  /** False when there was nothing to send (`notifyWhenEmpty: false`) or notify is off (`notify.enabled: false`). */
  sent: boolean;
  messages: number;
  /** Jobs marked notified (listed + lower-scored). */
  jobs: number;
  error?: string;
}

export interface DigestContext {
  profile: Profile;
  newlyBroken: readonly DigestBrokenSource[];
  now: Date;
  appUrl: string;
}

/** Gap between messages of one digest (Telegram: ~1 message/second per chat). */
const MESSAGE_GAP_MS = 1100;

/** Render the digest for the current candidates (plus `extra` ones, for dry-run previews). */
export async function renderCurrentDigest(
  db: Db,
  ctx: DigestContext,
  extra: readonly DigestCandidate[] = [],
): Promise<{ messages: DigestMessage[]; isEmpty: boolean }> {
  const candidates = [...(await listDigestCandidates(db)), ...extra];
  const tz = ctx.profile.notify.timezone;
  // Mondays (in the profile timezone): remind about sources that still need a config or are manual.
  const weekly = isMondayIn(ctx.now, tz) ? await countSourcesByStatus(db, ["manual", "unconfigured"]) : null;
  const model = buildDigest({
    candidates,
    newlyBroken: ctx.newlyBroken,
    now: ctx.now,
    timezone: tz,
    weekly,
    interestOrder: ctx.profile.interestOrder,
    scoring: ctx.profile.scoring,
  });
  return { messages: model.isEmpty ? [] : renderDigest(model, { appUrl: ctx.appUrl }), isEmpty: model.isEmpty };
}

/**
 * docs/pipeline.md step 11. Each message's jobs are marked notified right after it's delivered,
 * so a failure part-way only leaves the undelivered jobs for the next run. Never throws.
 */
export async function sendDigest(
  db: Db,
  ctx: DigestContext,
  deps: { notifier: Notifier; log: Logger; sleep?: (ms: number) => Promise<void> },
): Promise<DigestOutcome> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const outcome: DigestOutcome = { sent: false, messages: 0, jobs: 0 };
  if (!ctx.profile.notify.enabled) {
    // Nothing is marked notified, so these jobs are sent once notify is switched back on.
    deps.log.info({}, "digest: notify disabled in settings");
    return outcome;
  }
  try {
    const { messages, isEmpty } = await renderCurrentDigest(db, ctx);
    if (isEmpty && !ctx.profile.notify.notifyWhenEmpty) {
      deps.log.info({}, "digest: nothing new");
      return outcome;
    }
    const toSend = messages.length ? messages : [{ text: `<b>Job Radar</b>\nNothing new today`, jobIds: [] }];
    for (const [i, msg] of toSend.entries()) {
      if (i > 0) await sleep(MESSAGE_GAP_MS);
      await deps.notifier.send(msg.text);
      outcome.sent = true;
      outcome.messages++;
      if (msg.jobIds.length) await markJobsNotified(db, msg.jobIds, ctx.now);
      outcome.jobs += msg.jobIds.length;
    }
    deps.log.info({ messages: outcome.messages, jobs: outcome.jobs }, "digest sent");
  } catch (e) {
    outcome.error = (e as Error).message;
    deps.log.warn({ err: outcome.error, messages: outcome.messages, jobs: outcome.jobs }, "digest failed");
  }
  return outcome;
}
