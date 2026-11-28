"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { StatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ApiResponse } from "@/lib/api/contracts";
import { formatDateTime } from "@/lib/format";
import { useJobs, useSource } from "@/lib/query/hooks";
import { cn } from "@/lib/utils";
import { ConfigEditor } from "./config-editor";
import { SourceActions } from "./source-actions";

type History = ApiResponse<"GET /api/sources/:id">["history"];

/** Last 30 run results, oldest → newest: bar height = job count, red = failed. */
function HealthSparkline({ history }: { history: History }) {
  const points = [...history].reverse();
  if (points.length === 0) return <p className="text-sm text-muted-foreground">No runs yet.</p>;
  const max = Math.max(1, ...points.map((p) => p.jobCount));
  return (
    <div className="flex h-16 items-end gap-0.5" role="img" aria-label={`Last ${points.length} runs: ${points.filter((p) => !p.ok).length} failed`}>
      {points.map((p) => (
        <Tooltip key={p.runId}>
          <TooltipTrigger asChild>
            <Link
              href={`/runs/${p.runId}`}
              className={cn("w-2 min-w-1 flex-1 rounded-sm", p.ok ? "bg-emerald-600/70" : "bg-destructive")}
              style={{ height: `${p.ok ? Math.max(8, (p.jobCount / max) * 100) : 100}%` }}
              aria-label={`${formatDateTime(p.startedAt)}: ${p.ok ? `${p.jobCount} jobs` : "failed"}`}
            />
          </TooltipTrigger>
          <TooltipContent>
            {formatDateTime(p.startedAt)} · {p.ok ? `${p.jobCount} jobs, ${p.newCount} new` : p.error ?? "failed"}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

export function SourceDetail({ id }: { id: string }) {
  const q = useSource(id);
  const jobs = useJobs({ sourceId: id, state: "all", pageSize: 20, sort: "firstSeen" });
  if (q.isPending) return <ListSkeleton rows={4} className="h-24" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { source, history } = q.data;

  return (
    <>
      <Link href="/sources" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Sources
      </Link>
      <PageHeader title={source.ownerName} description={source.url ?? "No career URL"} />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <StatusBadge status={source.status} />
        {source.adapter && <Badge variant="secondary">{source.adapter}</Badge>}
        {source.configOrigin && <Badge variant="outline">config: {source.configOrigin}</Badge>}
        {!source.enabled && <Badge variant="outline">disabled</Badge>}
        <span className="text-sm text-muted-foreground">
          last run <TimeAgo date={source.lastRunAt} /> · last ok <TimeAgo date={source.lastOkAt} /> · {source.lastJobCount ?? "–"} jobs
        </span>
      </div>
      {source.notes && <p className="mb-4 rounded-md bg-muted p-3 text-sm">{source.notes}</p>}
      {source.lastError && <p className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 font-mono text-xs break-words">{source.lastError}</p>}
      <div className="mb-6">
        <SourceActions source={source} showDetailLink={false} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Health (last 30 runs)</CardTitle>
          </CardHeader>
          <CardContent>
            <HealthSparkline history={history} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent jobs</CardTitle>
          </CardHeader>
          <CardContent>
            {jobs.isPending ? (
              <ListSkeleton rows={3} className="h-6" />
            ) : jobs.data?.items.length ? (
              <ul className="space-y-1 text-sm">
                {jobs.data.items.map((j) => (
                  <li key={j.id} className="flex items-baseline justify-between gap-2">
                    <a href={j.url} target="_blank" rel="noreferrer" className="truncate underline-offset-4 hover:underline">
                      {j.title}
                    </a>
                    <span className="shrink-0 text-xs text-muted-foreground">{j.state === "closed" ? "closed" : <TimeAgo date={j.firstSeenAt} />}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No stored jobs from this source.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Config</CardTitle>
        </CardHeader>
        <CardContent>
          <ConfigEditor key={JSON.stringify(source.adapterConfig)} sourceId={source.id} initialAdapter={source.adapter} initialConfig={source.adapterConfig ?? undefined} />
        </CardContent>
      </Card>
    </>
  );
}
