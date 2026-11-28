"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowLeft, ExternalLink } from "lucide-react";
import { StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/lib/api/contracts";
import { formatDateTime, formatDuration } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useRun, useRuns } from "@/lib/query/hooks";

type Run = ApiResponse<"GET /api/runs">["items"][number];

const duration = (r: Pick<Run, "startedAt" | "finishedAt">) =>
  r.finishedAt ? formatDuration(new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) : "running…";

export function RunsList() {
  const runs = useRuns({ limit: 100 });
  if (runs.isPending) return <ListSkeleton rows={8} className="h-10" />;
  if (runs.isError) return <ErrorState error={runs.error} onRetry={() => void runs.refetch()} />;
  if (!runs.data.items.length) return <EmptyState icon={Activity} title="No runs yet">Start one with Run scan, or wait for the daily cron.</EmptyState>;
  const items = runs.data.items;

  return (
    <>
      <ul className="space-y-2 md:hidden">
        {items.map((r) => (
          <li key={r.id}>
            <Link href={`/runs/${r.id}`} className="grid gap-1 rounded-lg border bg-card p-3">
              <span className="flex items-center justify-between gap-2">
                <TimeAgo date={r.startedAt} className="font-medium" />
                <StatusBadge status={r.status} />
              </span>
              <span className="text-xs text-muted-foreground">
                {r.trigger} · {duration(r)} · sources {r.sourcesOk}/{r.sourcesTotal} · {r.jobsNew} new ({r.jobsNewMatching} pass) · {r.jobsClosed} closed
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="hidden rounded-lg border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Started</TableHead>
              <TableHead>Trigger</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Sources ok / failed</TableHead>
              <TableHead className="text-right">New / matching / closed</TableHead>
              <TableHead className="text-right">LLM tokens</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/runs/${r.id}`} className="underline-offset-4 hover:underline">
                    {formatDateTime(r.startedAt)}
                  </Link>
                </TableCell>
                <TableCell><Badge variant="outline">{r.trigger}</Badge></TableCell>
                <TableCell className="tabular-nums">{duration(r)}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="text-right tabular-nums">{r.sourcesOk} / {r.sourcesFailed}</TableCell>
                <TableCell className="text-right tabular-nums">{r.jobsNew} / {r.jobsNewMatching} / {r.jobsClosed}</TableCell>
                <TableCell className="text-right tabular-nums">{r.llmTokens || "–"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export function RunDetail({ id }: { id: string }) {
  const q = useRun(id);
  const taskId = q.data?.run.taskId ?? null;
  const task = useQuery({ queryKey: qk.task(taskId ?? ""), queryFn: () => api.tasks.get(taskId!), enabled: !!taskId });
  if (q.isPending) return <ListSkeleton rows={6} className="h-10" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { run, results } = q.data;

  return (
    <>
      <Link href="/runs" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Runs
      </Link>
      <PageHeader title={`Run ${formatDateTime(run.startedAt)}`} description={`${run.trigger} · ${duration(run)}`} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={run.status} />
        <span className="text-muted-foreground">
          sources {run.sourcesOk}/{run.sourcesTotal} ok · fetched {run.jobsFetched} · new {run.jobsNew} ({run.jobsNewMatching} pass) · closed {run.jobsClosed}
        </span>
        {task.data?.ghRunUrl && (
          <a href={task.data.ghRunUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-4 hover:underline">
            GitHub run <ExternalLink aria-hidden className="size-3" />
          </a>
        )}
      </div>
      {run.error && <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 font-mono text-xs break-words">{run.error}</p>}
      {results.length === 0 ? (
        <p className="text-sm text-muted-foreground">No per-source results (older than 90 days, or nothing ran).</p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead className="hidden sm:table-cell">Adapter</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="text-right">Jobs</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((r) => (
                <TableRow key={r.sourceId}>
                  <TableCell className="whitespace-normal">
                    <Link href={`/sources/${r.sourceId}`} className="underline-offset-4 hover:underline">{r.ownerName}</Link>
                    {r.error && <p className="mt-1 font-mono text-[11px] break-words text-destructive">{r.error}</p>}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">{r.adapter ?? "–"}</TableCell>
                  <TableCell><StatusBadge status={r.ok ? "ok" : "failed"} /></TableCell>
                  <TableCell className="text-right tabular-nums">{r.jobCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.newCount}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{formatDuration(r.durationMs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
