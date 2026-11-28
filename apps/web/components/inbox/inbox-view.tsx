"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Clock, ExternalLink, Inbox, MapPinned, X } from "lucide-react";
import { InterestBadge, ScoreBadge, SizeLabel, WorkplaceBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { RunScan } from "@/components/run-scan";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ApiResponse } from "@/lib/api/contracts";
import { useJobs } from "@/lib/query/hooks";
import { formatNextScan } from "@/lib/schedule";
import { useSearchParamState } from "@/lib/search-params";
import { useHotkeys } from "@/lib/use-hotkeys";
import { cn } from "@/lib/utils";
import { useInboxTriage, type TriageAction } from "./use-triage";

type Job = ApiResponse<"GET /api/jobs">["items"][number];
const ANY = "any";

interface Group {
  key: string;
  company: string;
  companyId: string | null;
  interest: string | null;
  size: string | null;
  jobs: Job[];
}

/** Group by company; groups ordered by their newest job (newest first), jobs newest first. */
function groupByCompany(jobs: readonly Job[]): Group[] {
  const map = new Map<string, Group>();
  for (const j of jobs) {
    const key = j.companyId ?? `name:${j.companyName.toLowerCase()}`;
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, company: j.companyName, companyId: j.companyId, interest: j.interest, size: j.size, jobs: [] }));
    g.jobs.push(j);
  }
  const newest = (g: Group) => Math.max(...g.jobs.map((j) => new Date(j.firstSeenAt).getTime()));
  return [...map.values()].sort((a, b) => newest(b) - newest(a) || a.company.localeCompare(b.company));
}

function Filters({ interests }: { interests: string[] }) {
  const { get, set } = useSearchParamState();
  const [company, setCompany] = useState(get("company") ?? "");
  useEffect(() => {
    const id = setTimeout(() => set({ company: company.trim() || null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on the input only
  }, [company]);

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
      <div className="col-span-2 grid gap-1 sm:w-56">
        <Label htmlFor="f-company">Company</Label>
        <Input id="f-company" placeholder="Search companies" value={company} onChange={(e) => setCompany(e.target.value)} />
      </div>
      <div className="grid gap-1 sm:w-36">
        <Label htmlFor="f-workplace">Workplace</Label>
        <Select value={get("workplace") ?? ANY} onValueChange={(v) => set({ workplace: v === ANY ? null : v })}>
          <SelectTrigger id="f-workplace" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any</SelectItem>
            <SelectItem value="remote">Remote</SelectItem>
            <SelectItem value="hybrid">Hybrid</SelectItem>
            <SelectItem value="onsite">On-site</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1 sm:w-40">
        <Label htmlFor="f-interest">Interest</Label>
        <Select value={get("interest") ?? ANY} onValueChange={(v) => set({ interest: v === ANY ? null : v })}>
          <SelectTrigger id="f-interest" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any</SelectItem>
            {interests.map((i) => (
              <SelectItem key={i} value={i}>
                {i}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1 sm:w-28">
        <Label htmlFor="f-score">Min score</Label>
        <Input
          id="f-score"
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          placeholder="–"
          defaultValue={get("minScore") ?? ""}
          onBlur={(e) => set({ minScore: e.target.value ? Math.min(100, Math.max(0, Number(e.target.value))) : null })}
        />
      </div>
      <div className="flex h-9 items-center gap-2">
        <Checkbox id="f-review" checked={get("review") !== "0"} onCheckedChange={(c) => set({ review: c ? null : "0" })} />
        <Label htmlFor="f-review" className="font-normal">
          Include &ldquo;check location&rdquo;
        </Label>
      </div>
    </div>
  );
}

function JobRow({ job, selected, onSelect, onAction }: { job: Job; selected: boolean; onSelect: () => void; onAction: (a: TriageAction) => void }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <li
      ref={ref}
      data-selected={selected || undefined}
      aria-current={selected || undefined}
      onClick={onSelect}
      className={cn(
        "grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-[1fr_auto] sm:items-center",
        selected && "ring-2 ring-ring",
      )}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <a href={job.url} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
            {job.title}
          </a>
          <ScoreBadge score={job.score} />
          {job.filter === "review" && (
            <Badge variant="outline" className="border-amber-500/60 text-amber-700 dark:text-amber-400" title={job.filterReason}>
              <MapPinned aria-hidden /> check location
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {job.location && <span>{job.location}</span>}
          <WorkplaceBadge workplace={job.workplace} />
          {job.salary && <span>{job.salary}</span>}
          <TimeAgo date={job.firstSeenAt} prefix="first seen" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={(e) => { e.stopPropagation(); onAction("apply"); }} aria-keyshortcuts="a">
          <Check aria-hidden /> Apply
        </Button>
        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); onAction("later"); }} aria-keyshortcuts="l">
          <Clock aria-hidden /> Later
        </Button>
        <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); onAction("skip"); }} aria-keyshortcuts="s">
          <X aria-hidden /> Skip
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <a href={job.url} target="_blank" rel="noreferrer" aria-keyshortcuts="o" onClick={(e) => e.stopPropagation()}>
            <ExternalLink aria-hidden /> Open
          </a>
        </Button>
      </div>
    </li>
  );
}

export function InboxView() {
  const { get, getInt } = useSearchParamState();
  const query = {
    state: "open" as const,
    triage: ["new" as const],
    applied: false,
    sort: "firstSeen" as const,
    pageSize: 200,
    filter: get("review") === "0" ? ("pass" as const) : undefined,
    workplace: get("workplace") ? [get("workplace") as "remote" | "hybrid" | "onsite"] : undefined,
    interest: get("interest") ? [get("interest")!] : undefined,
    companyQ: get("company"),
    minScore: getInt("minScore"),
  };
  const jobs = useJobs(query);
  const { hidden, triage } = useInboxTriage();
  const [selected, setSelected] = useState(0);

  const visible = useMemo(() => (jobs.data?.items ?? []).filter((j) => !hidden.has(j.id)), [jobs.data, hidden]);
  const groups = useMemo(() => groupByCompany(visible), [visible]);
  const ordered = useMemo(() => groups.flatMap((g) => g.jobs), [groups]);
  const interests = useMemo(
    () => [...new Set((jobs.data?.items ?? []).map((j) => j.interest).filter((i): i is string => !!i))].sort(),
    [jobs.data],
  );
  const index = Math.min(selected, Math.max(ordered.length - 1, 0));
  const current = ordered[index];

  const act = (a: TriageAction) => current && void triage(current, a);
  useHotkeys({
    j: () => setSelected(Math.min(index + 1, ordered.length - 1)),
    k: () => setSelected(Math.max(index - 1, 0)),
    a: () => act("apply"),
    l: () => act("later"),
    s: () => act("skip"),
    o: () => current && window.open(current.url, "_blank", "noopener"),
  });

  return (
    <>
      <Filters interests={interests} />
      {jobs.isPending ? (
        <ListSkeleton />
      ) : jobs.isError ? (
        <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : ordered.length === 0 ? (
        <EmptyState icon={Inbox} title="Inbox zero">
          <p className="mb-4">Next scan at {formatNextScan(new Date())} (Kyiv).</p>
          <div className="flex justify-center">
            <RunScan size="default" />
          </div>
        </EmptyState>
      ) : (
        <>
          <p className="mb-3 hidden text-xs text-muted-foreground sm:block">
            {ordered.length} jobs · keys: <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>a</kbd> apply · <kbd>l</kbd> later · <kbd>s</kbd> skip · <kbd>o</kbd> open
          </p>
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`g-${g.key}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 id={`g-${g.key}`} className="text-base font-semibold">
                    {g.companyId ? (
                      <Link href={`/companies/${g.companyId}`} className="underline-offset-4 hover:underline">
                        {g.company}
                      </Link>
                    ) : (
                      g.company
                    )}
                  </h2>
                  <InterestBadge interest={g.interest} />
                  <SizeLabel size={g.size} />
                  <span className="text-xs text-muted-foreground">· {g.jobs.length}</span>
                </div>
                <ul className="space-y-2">
                  {g.jobs.map((j) => (
                    <JobRow
                      key={j.id}
                      job={j}
                      selected={current?.id === j.id}
                      onSelect={() => setSelected(ordered.indexOf(j))}
                      onAction={(a) => void triage(j, a)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {jobs.data && jobs.data.total > jobs.data.items.length && (
            <p className="mt-4 text-sm text-muted-foreground">
              Showing the newest {jobs.data.items.length} of {jobs.data.total}. Triage these to see more.
            </p>
          )}
        </>
      )}
    </>
  );
}
