import { createTelegramSender, renderFailure } from "@job-radar/notify";
import { withWorker } from "../context";
import { appUrlOrLocal, githubRunUrl, notifyEnv } from "../env";
import { runScan, type ScanOptions, type ScanSummary } from "../scan/runScan";
import { formatTable } from "../table";

export interface ScanCliOptions {
  source?: string[];
  dryRun: boolean;
  notify: boolean;
  includeBroken: boolean;
  trigger: ScanOptions["trigger"];
}

/**
 * Exit code: 0 ok/partial/locked, 1 failed.
 * A real run with notify validates the Telegram env first (fail fast), and an unhandled error
 * (DB unreachable, Supabase paused, a bug) sends a short alert before it's rethrown.
 */
export async function scanCommand(o: ScanCliOptions): Promise<number> {
  const env = o.notify && !o.dryRun ? notifyEnv() : null;
  const appUrl = env?.APP_URL ?? appUrlOrLocal();
  const notifier = env ? createTelegramSender({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID }) : undefined;
  try {
    return await withWorker(async ({ db, log }) => {
      const summary = await runScan(
        { trigger: o.trigger, sourceIds: o.source, dryRun: o.dryRun, notify: o.notify, includeBroken: o.includeBroken },
        { db, log, notifier, appUrl },
      );
      printSummary(summary);
      return summary.status === "failed" ? 1 : 0;
    });
  } catch (e) {
    if (notifier) {
      const text = renderFailure({ error: (e as Error)?.message ?? String(e), runUrl: githubRunUrl(), appUrl });
      await notifier.send(text).catch((err: unknown) => console.error(`failure alert not sent: ${(err as Error).message}`));
    }
    throw e;
  }
}

export function printSummary(s: ScanSummary): void {
  if (s.status === "locked") {
    console.log("scan already running");
    return;
  }
  if (s.detected.length) {
    console.log("\nDetection");
    console.log(formatTable(s.detected, ["source", "saved", "note"], 90));
  }
  console.log(`\n${s.dryRun ? "DRY RUN (nothing written)" : `run ${s.runId}`}: ${s.status}`);
  if (s.sources.length) console.log(formatTable(s.sources, ["source", "adapter", "status", "fetched", "new", "review", "rejected", "closed", "ms", "error"]));
  else console.log("no runnable sources");
  const c = s.counters;
  console.log(
    `\nsources ${c.sourcesOk}/${c.sourcesTotal} ok · fetched ${c.jobsFetched} · new ${c.jobsNew} (${c.jobsNewMatching} pass) · closed ${c.jobsClosed} · applied ${s.jobsApplied}`,
  );
  if (s.digest) {
    const d = s.digest;
    console.log(
      d.error
        ? `digest FAILED after ${d.messages} message(s): ${d.error}`
        : d.sent
          ? `digest sent: ${d.messages} message(s), ${d.jobs} job(s)`
          : "digest: nothing new, not sent",
    );
  }
  if (s.digestPreview) {
    const all = s.digestPreview;
    if (all.length === 0) console.log("digest preview: nothing new");
    all.forEach((text, i) => console.log(`\n--- digest preview ${i + 1}/${all.length} (${text.length} chars) ---\n${text}`));
  }
}
