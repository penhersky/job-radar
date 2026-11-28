"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Play } from "lucide-react";
import { TaskStatus } from "@/components/task-status";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api/client";
import { qk } from "@/lib/query/keys";
import { useActiveScan, useStartTask } from "@/lib/query/hooks";
import { cn } from "@/lib/utils";

const RUN_TONE: Record<string, string> = {
  ok: "text-emerald-700 dark:text-emerald-400",
  partial: "text-amber-700 dark:text-amber-400",
  failed: "text-destructive",
  running: "text-sky-700 dark:text-sky-400",
};

/** Top bar: the last run (time, status, new count) or "running…", plus Run scan with a live task view. */
export function RunScan({ size = "sm" }: { size?: "sm" | "default" }) {
  const last = useQuery({ queryKey: qk.runs({ limit: 1 }), queryFn: () => api.runs.list({ limit: 1 }), select: (d) => d.items[0] ?? null, refetchInterval: 60_000 });
  const active = useActiveScan();
  const start = useStartTask();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  /** The running scan (from any tab or device), else the last one started here. */
  const current = active.data?.id ?? taskId;
  const running = !!active.data || start.isPending;

  async function run() {
    setOpen(true);
    if (current && current !== finishedId) return; // already running: just show it
    const r = await start.mutateAsync({ type: "scan", payload: {} }).catch(() => null);
    if (r) setTaskId(r.task.id);
  }

  const run0 = last.data;
  return (
    <div className="flex items-center gap-2">
      <Link href={run0 ? `/runs/${run0.id}` : "/runs"} className="hidden sm:block">
        <Badge variant="outline" className="gap-1 font-normal">
          {running ? (
            <span className={RUN_TONE.running}>running…</span>
          ) : run0 ? (
            <>
              <TimeAgo date={run0.startedAt} className="text-muted-foreground" />
              <span className={cn("font-medium", RUN_TONE[run0.status])}>{run0.status}</span>
              <span className="text-muted-foreground">· {run0.jobsNew} new</span>
            </>
          ) : (
            <span className="text-muted-foreground">No runs yet</span>
          )}
        </Badge>
      </Link>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size={size} onClick={(e) => { e.preventDefault(); void run(); }} disabled={start.isPending}>
            {running || start.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <Play aria-hidden />}
            Run scan
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))]">
          {current ? (
            <TaskStatus key={current} taskId={current} onDone={() => setFinishedId(current)} />
          ) : start.isPending ? (
            <p className="text-sm text-muted-foreground">Starting…</p>
          ) : (
            <p className="text-sm text-muted-foreground">No scan running.</p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
