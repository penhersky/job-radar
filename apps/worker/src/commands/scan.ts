import { withWorker } from "../context";
import { runScan, type ScanOptions, type ScanSummary } from "../scan/runScan";
import { formatTable } from "../table";

export interface ScanCliOptions {
  source?: string[];
  dryRun: boolean;
  notify: boolean;
  includeBroken: boolean;
  trigger: ScanOptions["trigger"];
}

/** Exit code: 0 ok/partial/locked, 1 failed. */
export async function scanCommand(o: ScanCliOptions): Promise<number> {
  return withWorker(async ({ db, log }) => {
    const summary = await runScan(
      { trigger: o.trigger, sourceIds: o.source, dryRun: o.dryRun, notify: o.notify, includeBroken: o.includeBroken },
      { db, log },
    );
    printSummary(summary);
    return summary.status === "failed" ? 1 : 0;
  });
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
    `\nsources ${c.sourcesOk}/${c.sourcesTotal} ok · fetched ${c.jobsFetched} · new ${c.jobsNew} (${c.jobsNewMatching} pass) · closed ${c.jobsClosed}`,
  );
}
