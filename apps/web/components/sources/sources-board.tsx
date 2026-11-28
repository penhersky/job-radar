"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Radio } from "lucide-react";
import { StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ApiResponse } from "@/lib/api/contracts";
import { hostOf } from "@/lib/format";
import { useSources } from "@/lib/query/hooks";
import { SourceActions } from "./source-actions";

type Source = ApiResponse<"GET /api/sources">["items"][number];

/** Board order: what needs attention first (docs/web-ui.md → Sources). */
const ORDER = ["broken", "suspect", "unconfigured", "manual", "ok", "disabled"] as const;
const TITLE: Record<string, string> = {
  broken: "Broken",
  suspect: "Suspect",
  unconfigured: "Unconfigured",
  manual: "Manual",
  ok: "OK",
  disabled: "Disabled",
};

export function SourceCard({ source }: { source: Source }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Link href={`/sources/${source.id}`} className="underline-offset-4 hover:underline">
            {source.ownerName}
          </Link>
          {source.adapter && <Badge variant="secondary">{source.adapter}</Badge>}
          {!source.enabled && <Badge variant="outline">disabled</Badge>}
          {source.ownerType === "resource" && <Badge variant="outline">agency</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 px-4">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <dt>Page</dt>
          <dd className="truncate">{source.url ? <a href={source.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{hostOf(source.url)}</a> : "–"}</dd>
          <dt>Last run</dt>
          <dd><TimeAgo date={source.lastRunAt} /></dd>
          <dt>Last count</dt>
          <dd>{source.lastJobCount ?? "–"}</dd>
        </dl>
        {source.lastError && <p className="line-clamp-3 rounded bg-muted p-2 font-mono text-[11px] break-words">{source.lastError}</p>}
        <SourceActions source={source} />
      </CardContent>
    </Card>
  );
}

export function SourcesBoard() {
  const sources = useSources({});
  const groups = useMemo(() => {
    const by = new Map<string, Source[]>();
    for (const s of sources.data?.items ?? []) {
      const key = s.enabled ? s.status : "disabled";
      by.set(key, [...(by.get(key) ?? []), s]);
    }
    return ORDER.map((status) => ({ status, items: (by.get(status) ?? []).sort((a, b) => a.ownerName.localeCompare(b.ownerName)) })).filter((g) => g.items.length);
  }, [sources.data]);

  if (sources.isPending) return <ListSkeleton rows={6} className="h-32" />;
  if (sources.isError) return <ErrorState error={sources.error} onRetry={() => void sources.refetch()} />;
  if (groups.length === 0) return <EmptyState icon={Radio} title="No sources yet">Add a company with a career page, or import the sheet with <code>pnpm db:seed --file</code>.</EmptyState>;

  return (
    <div className="space-y-8">
      <nav aria-label="Jump to status" className="flex flex-wrap gap-2">
        {groups.map((g) => (
          <a key={g.status} href={`#s-${g.status}`}>
            <StatusBadge status={g.status} className="cursor-pointer" />
            <span className="ml-1 text-xs text-muted-foreground">{g.items.length}</span>
          </a>
        ))}
      </nav>
      {groups.map((g) => (
        <section key={g.status} id={`s-${g.status}`} aria-labelledby={`h-${g.status}`} className="scroll-mt-20">
          <h2 id={`h-${g.status}`} className="mb-3 text-lg font-semibold">
            {TITLE[g.status]} <span className="text-sm font-normal text-muted-foreground">({g.items.length})</span>
          </h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {g.items.map((s) => (
              <SourceCard key={s.id} source={s} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
