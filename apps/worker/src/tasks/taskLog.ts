import type { Logger } from "@job-radar/adapters";
import { appendTaskLog, type DbOrTx } from "@job-radar/db";

/** `[12:03:01] source elevenlabs ok · 109 jobs · 0 new · 498 ms`: the short form shown in the UI. */
export function formatTaskLine(obj: object | string, msg: string | undefined, now: Date, timeZone = "Europe/Kyiv"): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(now);
  if (typeof obj === "string") return `[${time}] ${obj}`;
  const o = obj as Record<string, unknown>;
  let text: string;
  if (msg === "source") {
    text = `source ${o.source} ${o.ok ? "ok" : "FAILED"} · ${o.count} jobs · ${o.new} new · ${o.ms} ms${o.error ? ` · ${o.error}` : ""}`;
  } else if (msg === "detect") {
    text = `detect ${o.source}: ${o.detected ?? "nothing found"}${o.verified ? " (verified)" : ""}${o.saved ? ", saved" : ""}`;
  } else if (msg === "scan finished") {
    text = `scan ${o.status}: ${o.sourcesOk}/${o.sourcesTotal} sources ok · ${o.jobsNew} new · ${o.jobsClosed} closed · ${o.notified ?? 0} notified`;
  } else {
    const rest = Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== null && typeof v !== "object")
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    text = [msg, rest].filter(Boolean).join(" ");
  }
  return `[${time}] ${text.slice(0, 500)}`;
}

export interface TaskLogger extends Logger {
  /** Flush what's buffered and stop the timer. */
  close(): Promise<void>;
}

/**
 * Tee logger for a worker task: every info/warn line goes to the normal logger and, in short form,
 * to `worker_tasks.log`, batched to at most one DB write per `intervalMs` (docs/pipeline.md step 0).
 */
export function createTaskLogger(
  db: DbOrTx,
  taskId: string,
  inner: Logger,
  opts: { intervalMs?: number; now?: () => Date } = {},
): TaskLogger {
  const now = opts.now ?? (() => new Date());
  let buffer: string[] = [];
  let flushing: Promise<void> = Promise.resolve();

  const flush = () => {
    if (buffer.length === 0) return flushing;
    const lines = buffer;
    buffer = [];
    flushing = flushing.then(() => appendTaskLog(db, taskId, lines)).catch((e: unknown) => inner.warn({ err: (e as Error).message }, "task log write failed"));
    return flushing;
  };
  const timer = setInterval(() => void flush(), opts.intervalMs ?? 1000);
  timer.unref?.();

  const push = (obj: object | string, msg?: string) => buffer.push(formatTaskLine(obj, msg, now()));
  return {
    debug: (obj, msg) => inner.debug(obj, msg),
    info(obj, msg) {
      inner.info(obj, msg);
      push(obj, msg);
    },
    warn(obj, msg) {
      inner.warn(obj, msg);
      push(obj, msg);
    },
    async close() {
      clearInterval(timer);
      await flush();
    },
  };
}
