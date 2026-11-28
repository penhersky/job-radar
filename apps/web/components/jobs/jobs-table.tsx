"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper, rowSelectionFeature, tableFeatures, useTable, type RowSelectionState } from "@tanstack/react-table";
import { ArrowDownWideNarrow, ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { toast } from "sonner";
import { ScoreBadge, StatusBadge, WorkplaceBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api/client";
import { TRIAGES, type ApiResponse } from "@/lib/api/contracts";
import { useJobs } from "@/lib/query/hooks";
import { useSearchParamState } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { JobSheet } from "./job-sheet";

type Job = ApiResponse<"GET /api/jobs">["items"][number];
type Sort = "firstSeen" | "lastSeen" | "score" | "company";
const ANY = "any";
const PAGE_SIZE = 50;
const features = tableFeatures({ rowSelectionFeature });
const helper = createColumnHelper<typeof features, Job>();
const NO_ROWS: Job[] = [];

function SortHeader({ label, sort, current, onSort }: { label: string; sort: Sort; current: Sort; onSort: (s: Sort) => void }) {
  return (
    <button type="button" onClick={() => onSort(sort)} className={cn("inline-flex items-center gap-1", current === sort && "font-semibold text-foreground")} aria-pressed={current === sort}>
      {label}
      {current === sort && <ArrowDownWideNarrow aria-hidden className="size-3" />}
    </button>
  );
}

export function JobsTable() {
  const { get, getInt, set } = useSearchParamState();
  const sort = (get("sort") as Sort | undefined) ?? "firstSeen";
  const page = getInt("page") ?? 1;
  const query = {
    state: (get("state") as "open" | "closed" | "all" | undefined) ?? "open",
    triage: get("triage") ? [get("triage") as (typeof TRIAGES)[number]] : undefined,
    q: get("q"),
    companyQ: get("company"),
    sourceId: get("source"),
    minScore: getInt("minScore"),
    sort,
    page,
    pageSize: PAGE_SIZE,
  };
  const jobs = useJobs(query);
  const qc = useQueryClient();
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState(get("q") ?? "");
  const [company, setCompany] = useState(get("company") ?? "");
  useEffect(() => {
    const id = setTimeout(() => set({ q: q.trim() || null, company: company.trim() || null, page: null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce the inputs only
  }, [q, company]);

  const onSort = (s: Sort) => set({ sort: s === "firstSeen" ? null : s, page: null });
  const columns = useMemo(
    () =>
      helper.columns([
        helper.display({
          id: "select",
          header: ({ table }) => (
            <Checkbox aria-label="Select all on this page" checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")} onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)} />
          ),
          cell: ({ row }) => <Checkbox aria-label={`Select ${row.original.title}`} checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} />,
        }),
        helper.display({ id: "company", header: () => <SortHeader label="Company" sort="company" current={sort} onSort={onSort} />, cell: ({ row }) => row.original.companyName }),
        helper.display({ id: "title", header: "Title", cell: ({ row }) => <span className="font-medium">{row.original.title}</span> }),
        helper.display({ id: "location", header: "Location", cell: ({ row }) => <span className="line-clamp-2 text-muted-foreground">{row.original.location ?? "–"}</span> }),
        helper.display({ id: "workplace", header: "Workplace", cell: ({ row }) => <WorkplaceBadge workplace={row.original.workplace} /> }),
        helper.display({ id: "score", header: () => <SortHeader label="Score" sort="score" current={sort} onSort={onSort} />, cell: ({ row }) => <ScoreBadge score={row.original.score} /> }),
        helper.display({ id: "triage", header: "Triage", cell: ({ row }) => <Badge variant="secondary">{row.original.triage}</Badge> }),
        helper.display({ id: "state", header: "State", cell: ({ row }) => <StatusBadge status={row.original.state} /> }),
        helper.display({ id: "firstSeen", header: () => <SortHeader label="First seen" sort="firstSeen" current={sort} onSort={onSort} />, cell: ({ row }) => <TimeAgo date={row.original.firstSeenAt} /> }),
        helper.display({ id: "lastSeen", header: () => <SortHeader label="Last seen" sort="lastSeen" current={sort} onSort={onSort} />, cell: ({ row }) => <TimeAgo date={row.original.lastSeenAt} /> }),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSort only depends on `sort`
    [sort],
  );
  const table = useTable({
    features,
    columns,
    data: jobs.data?.items ?? NO_ROWS,
    getRowId: (r) => r.id,
    state: { rowSelection: selection },
    onRowSelectionChange: setSelection,
  });

  // Only rows on the current page count (selection survives paging, but bulk acts on what you see).
  const visibleIds = new Set((jobs.data?.items ?? []).map((j) => j.id));
  const selectedIds = Object.keys(selection).filter((k) => selection[k] && visibleIds.has(k));
  async function bulk(triage: (typeof TRIAGES)[number]) {
    try {
      const r = await api.jobs.bulkTriage({ ids: selectedIds, triage });
      toast.success(`${r.updated} jobs → ${triage}`);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
    } catch (e) {
      toast.error(`Bulk update failed: ${(e as Error).message}`);
    }
  }

  const total = jobs.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:flex lg:flex-wrap lg:items-end">
        <div className="col-span-2 grid gap-1 lg:w-56">
          <Label htmlFor="jf-q">Title</Label>
          <Input id="jf-q" placeholder="Search titles" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="col-span-2 grid gap-1 lg:w-44">
          <Label htmlFor="jf-company">Company</Label>
          <Input id="jf-company" placeholder="Any company" value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <div className="grid gap-1 lg:w-32">
          <Label htmlFor="jf-state">State</Label>
          <Select value={query.state} onValueChange={(v) => set({ state: v === "open" ? null : v, page: null })}>
            <SelectTrigger id="jf-state" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="closed">Closed</SelectItem>
              <SelectItem value="all">All</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1 lg:w-32">
          <Label htmlFor="jf-triage">Triage</Label>
          <Select value={get("triage") ?? ANY} onValueChange={(v) => set({ triage: v === ANY ? null : v, page: null })}>
            <SelectTrigger id="jf-triage" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any</SelectItem>
              {TRIAGES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1 lg:w-36">
          <Label htmlFor="jf-source">Source id</Label>
          <Input id="jf-source" placeholder="e.g. elevenlabs" defaultValue={get("source") ?? ""} onBlur={(e) => set({ source: e.target.value.trim() || null, page: null })} />
        </div>
        <div className="grid gap-1 lg:w-28">
          <Label htmlFor="jf-score">Min score</Label>
          <Input id="jf-score" type="number" inputMode="numeric" min={0} max={100} placeholder="–" defaultValue={get("minScore") ?? ""} onBlur={(e) => set({ minScore: e.target.value || null, page: null })} />
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 p-2 text-sm" role="toolbar" aria-label="Bulk actions">
          <span className="mr-1">{selectedIds.length} selected → set triage:</span>
          {TRIAGES.map((t) => (
            <Button key={t} size="sm" variant="outline" onClick={() => void bulk(t)}>
              {t}
            </Button>
          ))}
        </div>
      )}

      {jobs.isPending ? (
        <ListSkeleton rows={8} className="h-10" />
      ) : jobs.isError ? (
        <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : total === 0 ? (
        <EmptyState icon={ListChecks} title="No jobs match these filters" />
      ) : (
        <>
          {/* Phone: cards */}
          <ul className="space-y-2 md:hidden">
            {table.getRowModel().rows.map((row) => {
              const j = row.original;
              return (
                <li key={row.id} className="flex gap-3 rounded-lg border bg-card p-3">
                  <Checkbox aria-label={`Select ${j.title}`} checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} className="mt-1" />
                  <button type="button" className="min-w-0 flex-1 space-y-1 text-left" onClick={() => setOpenId(j.id)}>
                    <span className="block font-medium">{j.title}</span>
                    <span className="block text-sm text-muted-foreground">{j.companyName}{j.location ? ` · ${j.location}` : ""}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs">
                      <ScoreBadge score={j.score} />
                      <Badge variant="secondary">{j.triage}</Badge>
                      <StatusBadge status={j.state} />
                      <TimeAgo date={j.firstSeenAt} className="text-muted-foreground" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {/* Desktop: table */}
          <div className="hidden rounded-lg border md:block">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id}>
                    {hg.headers.map((h) => (
                      <TableHead key={h.id}>{h.isPlaceholder ? null : <table.FlexRender header={h} />}</TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined} className="cursor-pointer" onClick={() => setOpenId(row.original.id)}>
                    {row.getAllCells().map((cell) => (
                      <TableCell key={cell.id} className="max-w-64 whitespace-normal">
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <nav className="mt-4 flex items-center justify-between gap-2 text-sm" aria-label="Pagination">
            <span className="text-muted-foreground">
              {total} jobs · page {page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => set({ page: page - 1 > 1 ? page - 1 : null })}>
                <ChevronLeft aria-hidden /> Prev
              </Button>
              <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => set({ page: page + 1 })}>
                Next <ChevronRight aria-hidden />
              </Button>
            </div>
          </nav>
        </>
      )}
      <JobSheet jobId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
