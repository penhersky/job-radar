"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { StatusBadge } from "@/components/badges";
import { formatDuration } from "@/lib/format";
import { useTask } from "@/lib/query/hooks";

/** Query keys a finished task can change. */
const AFFECTED: Record<string, string[][]> = {
  scan: [["runs"], ["jobs"], ["sources"], ["companies"]],
  detect: [["sources"], ["companies"]],
  test_source: [["sources"]],
};

/**
 * Live view of a worker task: status, elapsed time, the last 20 log lines and the GitHub run link.
 * Polls every 3 s while queued/running; invalidates the affected queries when it finishes.
 */
export function TaskStatus({ taskId, onDone }: { taskId: string; onDone?: (status: string, result: unknown) => void }) {
  const { data: task, error } = useTask(taskId);
  const qc = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const logRef = useRef<HTMLPreElement>(null);
  const finished = task && !["queued", "running"].includes(task.status);
  const reported = useRef(false);

  useEffect(() => {
    if (finished) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [finished]);

  useEffect(() => {
    if (!task || !finished || reported.current) return;
    reported.current = true;
    for (const key of AFFECTED[task.type] ?? []) void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
    onDone?.(task.status, task.result);
  }, [task, finished, qc, onDone]);

  const lines = (task?.log ?? "").trimEnd().split("\n").filter(Boolean).slice(-20);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [lines.length]);

  if (error) return <p className="text-sm text-destructive">Couldn&apos;t load the task: {(error as Error).message}</p>;
  if (!task) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" /> Loading task…</p>;

  const start = new Date(task.startedAt ?? task.requestedAt).getTime();
  const end = task.finishedAt ? new Date(task.finishedAt).getTime() : now;

  return (
    <div className="grid gap-2" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={task.status} />
        <span className="text-muted-foreground tabular-nums">{formatDuration(end - start)}</span>
        {task.ghRunUrl && (
          <a href={task.ghRunUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline">
            GitHub run <ExternalLink aria-hidden className="size-3" />
          </a>
        )}
      </div>
      {task.status === "queued" && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 aria-hidden className="size-3 animate-spin" /> Starting worker… usually under a minute.
        </p>
      )}
      {lines.length > 0 && (
        <pre ref={logRef} className="max-h-56 overflow-auto rounded-md bg-muted p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap" aria-label="Task log">
          {lines.join("\n")}
        </pre>
      )}
      {task.error && <p className="text-sm text-destructive">{task.error}</p>}
    </div>
  );
}
