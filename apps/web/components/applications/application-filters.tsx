"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APP_STATUS_LABEL, APP_STATUS_ORDER, type AppStatus } from "@/lib/app-status";
import { useSearchParamState } from "@/lib/search-params";
import { CompanyPicker } from "./company-picker";

/** Applications filters, kept in the URL (`status`, `followUp`, `company`, `companyName`, `from`, `to`, `q`). */
export function useApplicationFilters() {
  const sp = useSearchParamState();
  const status = (sp.get("status")?.split(",").filter((s): s is AppStatus => (APP_STATUS_ORDER as readonly string[]).includes(s)) ?? []);
  const query = {
    status: status.length ? status : undefined,
    needFollowUp: sp.get("followUp") === "1" ? true : undefined,
    companyId: sp.get("company"),
    appliedFrom: sp.get("from"),
    appliedTo: sp.get("to"),
    q: sp.get("q"),
  };
  return { ...sp, status, query };
}

export function ApplicationFilters() {
  const { get, set, status, query } = useApplicationFilters();
  const [q, setQ] = useState(get("q") ?? "");
  useEffect(() => {
    const id = setTimeout(() => set({ q: q.trim() || null }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce the input only
  }, [q]);
  const toggleStatus = (s: AppStatus, on: boolean) => {
    const next = on ? [...status, s] : status.filter((x) => x !== s);
    set({ status: next.length ? APP_STATUS_ORDER.filter((x) => next.includes(x)).join(",") : null });
  };
  const companyName = get("companyName");

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:flex lg:flex-wrap lg:items-end">
      <div className="col-span-2 grid gap-1 lg:w-56">
        <Label htmlFor="af-q">Search</Label>
        <Input id="af-q" placeholder="Company or position" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="col-span-2 grid gap-1 lg:w-52">
        <Label htmlFor="af-filter-company">Company</Label>
        <CompanyPicker
          id="af-filter-company"
          placeholder="Any company"
          value={query.companyId ? { companyId: query.companyId, companyName: companyName ?? "Selected company" } : null}
          onChange={(v) => set({ company: v?.companyId ?? null, companyName: v?.companyName ?? null })}
        />
      </div>
      <div className="col-span-2 grid gap-1 sm:col-span-1 lg:w-44">
        <Label htmlFor="af-status-filter">Status</Label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button id="af-status-filter" variant="outline" className="w-full justify-between font-normal">
              <span className="truncate">{status.length === 0 ? "Any status" : status.length === 1 ? APP_STATUS_LABEL[status[0]!] : `${status.length} statuses`}</span>
              <ChevronDown aria-hidden className="opacity-50" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {APP_STATUS_ORDER.map((s) => (
              <DropdownMenuCheckboxItem key={s} checked={status.includes(s)} onCheckedChange={(c) => toggleStatus(s, c)} onSelect={(e) => e.preventDefault()}>
                {APP_STATUS_LABEL[s]}
              </DropdownMenuCheckboxItem>
            ))}
            {status.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => set({ status: null })}>Clear</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="grid gap-1 lg:w-40">
        <Label htmlFor="af-from">Applied from</Label>
        <Input id="af-from" type="date" value={get("from") ?? ""} onChange={(e) => set({ from: e.target.value || null })} />
      </div>
      <div className="grid gap-1 lg:w-40">
        <Label htmlFor="af-to">Applied to</Label>
        <Input id="af-to" type="date" value={get("to") ?? ""} onChange={(e) => set({ to: e.target.value || null })} />
      </div>
      <Label className="col-span-2 h-9 font-normal lg:col-span-1">
        <Checkbox checked={query.needFollowUp === true} onCheckedChange={(c) => set({ followUp: c === true ? "1" : null })} /> Needs follow-up
      </Label>
    </div>
  );
}
