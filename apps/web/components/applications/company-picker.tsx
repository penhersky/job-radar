"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, Check, ChevronsUpDown, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api/client";
import { useCompanies } from "@/lib/query/hooks";
import { cn } from "@/lib/utils";

export interface CompanyValue {
  companyId: string | null;
  companyName: string;
}

/**
 * Company autocomplete over all companies (~70, filtered client-side). With `allowCreate`, a typed
 * name can become a new company (which also gets a source, `manual` without a career URL) or be
 * kept as a plain name. Without it (filters), only existing companies and "Any company".
 */
export function CompanyPicker({
  id,
  value,
  onChange,
  allowCreate = false,
  placeholder = "Choose a company",
  invalid,
}: {
  id?: string;
  value: CompanyValue | null;
  onChange: (v: CompanyValue | null) => void;
  allowCreate?: boolean;
  placeholder?: string;
  invalid?: boolean;
}) {
  const qc = useQueryClient();
  const companies = useCompanies({});
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const typed = search.trim();
  const exact = companies.data?.items.some((c) => c.name.toLowerCase() === typed.toLowerCase());

  const pick = (v: CompanyValue | null) => {
    onChange(v);
    setOpen(false);
    setSearch("");
  };

  async function create() {
    setCreating(true);
    try {
      const { id: companyId } = await api.companies.create({ name: typed });
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["sources"] });
      toast.success(`Company "${typed}" created`);
      pick({ companyId, companyName: typed });
    } catch (e) {
      toast.error(`Couldn't create the company: ${(e as Error).message}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-invalid={invalid || undefined} className="w-full justify-between font-normal">
          <span className={cn("truncate", !value?.companyName && "text-muted-foreground")}>{value?.companyName || placeholder}</span>
          <ChevronsUpDown aria-hidden className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search companies…" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>{companies.isPending ? "Loading…" : "No company found."}</CommandEmpty>
            {!allowCreate && value && (
              <CommandGroup>
                <CommandItem value="__any" onSelect={() => pick(null)}>
                  <X aria-hidden /> Any company
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup>
              {companies.data?.items.map((c) => (
                <CommandItem key={c.id} value={`${c.name} ${c.id}`} onSelect={() => pick({ companyId: c.id, companyName: c.name })}>
                  <Check aria-hidden className={cn(c.id === value?.companyId ? "opacity-100" : "opacity-0")} />
                  {c.name}
                </CommandItem>
              ))}
            </CommandGroup>
            {allowCreate && typed && !exact && (
              <CommandGroup heading="Not in the list">
                <CommandItem forceMount value="__create" disabled={creating} onSelect={() => void create()}>
                  <Plus aria-hidden /> Create company “{typed}”
                </CommandItem>
                <CommandItem forceMount value="__name" onSelect={() => pick({ companyId: null, companyName: typed })}>
                  <Building2 aria-hidden /> Use “{typed}” without a company
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
