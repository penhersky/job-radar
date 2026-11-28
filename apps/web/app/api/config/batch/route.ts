import { BatchEnvelope } from "@job-radar/config";
import { ModeQuery } from "@/lib/api/contracts";
import { importConfig } from "@/lib/server/config-import";
import { inlineBudgetMs } from "@/lib/server/inline";
import { NotFoundError, writeRoute } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface BatchResult {
  sourceId: string;
  ok: boolean | null;
  errors: { path: string; message: string }[];
  count: number;
  saved?: boolean;
  taskId?: string;
  timedOut?: boolean;
}

/**
 * Batch import (≤ 20 items), one after another inside the request budget. Items that don't fit come
 * back with `timedOut: true` so the caller can resend them.
 */
export const POST = writeRoute(
  BatchEnvelope,
  async ({ db, body, query }) => {
    const deadline = Date.now() + inlineBudgetMs();
    const results: BatchResult[] = [];
    for (const item of body.items) {
      const left = deadline - Date.now();
      if (left < 1000) {
        results.push({ sourceId: item.sourceId, ok: false, timedOut: true, count: 0, errors: [{ path: "", message: "not tried: the request budget is used up; resend" }] });
        continue;
      }
      try {
        const r = await importConfig(db, item.sourceId, item, query.mode, left);
        if (r.timedOut) {
          results.push({ sourceId: item.sourceId, ok: false, timedOut: true, count: 0, errors: [{ path: "", message: "the test run took too long; resend it alone" }] });
        } else {
          results.push({ sourceId: item.sourceId, ok: r.ok, errors: r.errors, count: r.count, saved: r.saved, taskId: r.taskId });
        }
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
        results.push({ sourceId: item.sourceId, ok: false, count: 0, errors: [{ path: "sourceId", message: "unknown source" }] });
      }
    }
    return { results };
  },
  { query: ModeQuery, auth: "config" },
);
