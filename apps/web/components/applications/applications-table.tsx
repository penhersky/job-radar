"use client";

import { useMemo } from "react";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, BellRing } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { APP_STATUS_CLOSED, APP_STATUS_LABEL } from "@/lib/app-status";
import { APPLICATION_SORTS, sortApplications, type ApplicationItem, type ApplicationSort as Sort, type SortDir as Dir } from "@/lib/applications";
import { formatDate } from "@/lib/format";
import { useSearchParamState } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { useApplicationDrawer } from "./application-drawer";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, ApplicationItem>();
const date = (d: string | null) => (d ? formatDate(d) : "–");

function StatusChip({ status }: { status: ApplicationItem["status"] }) {
  return (
    <Badge variant={APP_STATUS_CLOSED.has(status) ? "outline" : "secondary"} className={cn(APP_STATUS_CLOSED.has(status) && "text-muted-foreground")}>
      {APP_STATUS_LABEL[status]}
    </Badge>
  );
}

export function ApplicationsTable({ items }: { items: readonly ApplicationItem[] }) {
  const { get, set } = useSearchParamState();
  const { openApplication } = useApplicationDrawer();
  const sort = (APPLICATION_SORTS as readonly string[]).includes(get("sort") ?? "") ? (get("sort") as Sort) : "appliedOn";
  const dir: Dir = get("dir") === "asc" ? "asc" : get("dir") === "desc" ? "desc" : sort === "appliedOn" ? "desc" : "asc";
  const rows = useMemo(() => sortApplications(items, sort, dir), [items, sort, dir]);

  const columns = useMemo(() => {
    const onSort = (s: Sort) => {
      if (s === sort) set({ dir: dir === "asc" ? "desc" : "asc" });
      else set({ sort: s === "appliedOn" ? null : s, dir: null });
    };
    const head = (label: string, s: Sort) => {
      const SortHeader = () => (
        <button type="button" onClick={() => onSort(s)} className={cn("inline-flex items-center gap-1", sort === s && "font-semibold text-foreground")} aria-pressed={sort === s}>
          {label}
          {sort === s && (dir === "asc" ? <ArrowUpNarrowWide aria-hidden className="size-3" /> : <ArrowDownWideNarrow aria-hidden className="size-3" />)}
        </button>
      );
      return SortHeader;
    };
    return helper.columns([
      helper.display({ id: "appliedOn", header: head("Applied", "appliedOn"), cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.appliedOn)}</span> }),
      helper.display({ id: "company", header: head("Company", "company"), cell: ({ row }) => row.original.companyName }),
      helper.display({
        id: "position",
        header: head("Position", "position"),
        // A real button, so the row opens from the keyboard too (the row click is a mouse shortcut).
        cell: ({ row }) => (
          <button
            type="button"
            className="text-left font-medium underline-offset-4 hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              openApplication(row.original.id);
            }}
          >
            {row.original.position}
          </button>
        ),
      }),
      helper.display({ id: "status", header: head("Status", "status"), cell: ({ row }) => <StatusChip status={row.original.status} /> }),
      helper.display({ id: "followUp", header: head("Follow up", "followUp"), cell: ({ row }) => (row.original.needFollowUp ? <BellRing aria-label="Needs follow-up" className="size-4 text-amber-600" /> : null) }),
      helper.display({ id: "verdict", header: head("Verdict", "verdict"), cell: ({ row }) => row.original.verdict ?? "–" }),
      helper.display({ id: "resource", header: head("Resource", "resource"), cell: ({ row }) => row.original.resource ?? "–" }),
      helper.display({ id: "hrCallDate", header: head("HR call", "hrCallDate"), cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.hrCallDate)}</span> }),
      helper.display({ id: "techInterviewDate", header: head("Tech interview", "techInterviewDate"), cell: ({ row }) => <span className="whitespace-nowrap">{date(row.original.techInterviewDate)}</span> }),
      helper.display({ id: "targetSalary", header: head("Salary", "targetSalary"), cell: ({ row }) => row.original.targetSalary ?? "–" }),
    ]);
  }, [sort, dir, set, openApplication]);
  const table = useTable({ features, columns, data: rows, getRowId: (r) => r.id });

  return (
    <>
      {/* Phone: cards */}
      <ul className="space-y-2 md:hidden">
        {rows.map((a) => (
          <li key={a.id}>
            <button type="button" onClick={() => openApplication(a.id)} className="w-full space-y-1 rounded-lg border bg-card p-3 text-left">
              <span className="block font-medium">{a.position}</span>
              <span className="block text-sm text-muted-foreground">{a.companyName}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs">
                <StatusChip status={a.status} />
                {a.needFollowUp && <Badge variant="outline">follow up</Badge>}
                <span className="text-muted-foreground">{date(a.appliedOn)}</span>
              </span>
            </button>
          </li>
        ))}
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
              <TableRow key={row.id} className="cursor-pointer" onClick={() => openApplication(row.original.id)}>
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
      <p className="mt-3 text-sm text-muted-foreground">{rows.length} applications</p>
    </>
  );
}
