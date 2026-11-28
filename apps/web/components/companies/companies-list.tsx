"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ApiResponse } from "@/lib/api/contracts";
import { hostOf } from "@/lib/format";
import { useCompanies, useUpdateCompany } from "@/lib/query/hooks";
import { useSearchParamState } from "@/lib/search-params";
import { KNOWN_INTERESTS, KNOWN_SIZES, optionsFrom } from "./company-options";

type Company = ApiResponse<"GET /api/companies">["items"][number];
const NONE = "none";

/** Inline Select for interest / size: saves on change. */
function InlineSelect({ company, field, options }: { company: Company; field: "interest" | "size"; options: string[] }) {
  const update = useUpdateCompany(company.id);
  return (
    <Select
      value={company[field] ?? NONE}
      onValueChange={(v) => update.mutate({ [field]: v === NONE ? null : v }, { onSuccess: () => toast.success(`${company.name}: ${field} saved`) })}
    >
      <SelectTrigger size="sm" className="h-8 w-full min-w-32" aria-label={`${field} for ${company.name}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>–</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SourceChips({ sources }: { sources: Company["sources"] }) {
  if (!sources.length) return <span className="text-muted-foreground">–</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {sources.map((s) => (
        <Link key={s.id} href={`/sources/${s.id}`} title={`${s.id}${s.adapter ? ` (${s.adapter})` : ""}`}>
          <StatusBadge status={s.status} />
        </Link>
      ))}
    </span>
  );
}

export function CompaniesList() {
  const { get, set } = useSearchParamState();
  const [q, setQ] = useState(get("q") ?? "");
  useEffect(() => {
    const id = setTimeout(() => set({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce the input only
  }, [q]);
  const includeArchived = get("archived") === "1";
  const companies = useCompanies({ q: get("q"), includeArchived: includeArchived || undefined });
  const items = companies.data?.items;
  const interests = useMemo(() => optionsFrom(KNOWN_INTERESTS, (items ?? []).map((c) => c.interest)), [items]);
  const sizes = useMemo(() => optionsFrom(KNOWN_SIZES, (items ?? []).map((c) => c.size)), [items]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="grid w-full gap-1 sm:w-64">
          <Label htmlFor="c-q">Search</Label>
          <Input id="c-q" placeholder="Company name" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex h-9 items-center gap-2">
          <Checkbox id="c-archived" checked={includeArchived} onCheckedChange={(c) => set({ archived: c ? "1" : null })} />
          <Label htmlFor="c-archived" className="font-normal">Show archived</Label>
        </div>
      </div>
      {companies.isPending ? (
        <ListSkeleton rows={8} className="h-12" />
      ) : companies.isError ? (
        <ErrorState error={companies.error} onRetry={() => void companies.refetch()} />
      ) : !items?.length ? (
        <EmptyState icon={Building2} title="No companies">Add one, or import the sheet.</EmptyState>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {items.map((c) => (
              <li key={c.id} className="grid gap-2 rounded-lg border bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/companies/${c.id}`} className="font-medium underline-offset-4 hover:underline">
                    {c.name}
                  </Link>
                  <SourceChips sources={c.sources} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {hostOf(c.careerUrl) || "no career page"} · {c.openJobs} open jobs · {c.applications} applications
                  {c.archived && " · archived"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <InlineSelect company={c} field="interest" options={interests} />
                  <InlineSelect company={c} field="size" options={sizes} />
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden rounded-lg border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Interest</TableHead>
                  <TableHead>Career page</TableHead>
                  <TableHead>Sources</TableHead>
                  <TableHead className="text-right">Open jobs</TableHead>
                  <TableHead className="text-right">Applications</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id} className={c.archived ? "opacity-60" : undefined}>
                    <TableCell className="font-medium">
                      <Link href={`/companies/${c.id}`} className="underline-offset-4 hover:underline">
                        {c.name}
                      </Link>
                    </TableCell>
                    <TableCell><InlineSelect company={c} field="size" options={sizes} /></TableCell>
                    <TableCell><InlineSelect company={c} field="interest" options={interests} /></TableCell>
                    <TableCell className="max-w-48 truncate">
                      {c.careerUrl ? <a href={c.careerUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{hostOf(c.careerUrl)}</a> : "–"}
                    </TableCell>
                    <TableCell><SourceChips sources={c.sources} /></TableCell>
                    <TableCell className="text-right tabular-nums">{c.openJobs}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.applications}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </>
  );
}
