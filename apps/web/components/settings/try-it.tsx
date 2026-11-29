"use client";

import { useMemo, useState } from "react";
import { compileFilters, detectWorkplace, filterJob, type FilterSettings, type Workplace } from "@job-radar/core";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WORKPLACES } from "@/lib/api/contracts";
import { explainReason } from "@/lib/settings-form";
import { cn } from "@/lib/utils";

const RESULT_TONE = {
  pass: "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950",
  review: "bg-amber-500 text-amber-950",
  reject: "bg-destructive text-white",
} as const;

/**
 * Live "Try it": runs core's `filterJob` in the browser against the unsaved filters, so a change
 * can be checked before it's saved. Workplace is detected from the text like the scan does, or set.
 */
export function TryIt({ filters }: { filters: FilterSettings }) {
  const [title, setTitle] = useState("Senior Backend Engineer");
  const [location, setLocation] = useState("Remote, Europe");
  const [workplace, setWorkplace] = useState<"auto" | Workplace>("auto");

  const compiled = useMemo(() => {
    try {
      return { ok: true as const, filters: compileFilters(filters) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [filters]);
  const detected = detectWorkplace({ title, location: location || undefined });
  const effective = workplace === "auto" ? detected : workplace;
  const outcome = compiled.ok && title.trim() ? filterJob({ title, location: location || null, workplace: effective }, compiled.filters) : null;

  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor="try-title">Job title</Label>
        <Input id="try-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="try-location">Location</Label>
        <Input id="try-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Berlin, Germany" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="try-workplace">Workplace</Label>
        <Select value={workplace} onValueChange={(v) => setWorkplace(v as "auto" | Workplace)}>
          <SelectTrigger id="try-workplace" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">Detect from the text ({detected})</SelectItem>
            {WORKPLACES.map((w) => (
              <SelectItem key={w} value={w}>
                {w}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div aria-live="polite" className="min-h-16 rounded-md bg-muted p-3 text-sm">
        {!compiled.ok ? (
          <p className="text-destructive">Fix the pattern errors first ({compiled.error}).</p>
        ) : !outcome ? (
          <p className="text-muted-foreground">Type a job title.</p>
        ) : (
          <>
            <Badge className={cn("mb-2 uppercase", RESULT_TONE[outcome.result])}>{outcome.result}</Badge>
            <ul className="list-disc space-y-0.5 pl-5">
              {outcome.reasons.map((r) => (
                <li key={r}>{explainReason(r)}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              {outcome.result === "reject" ? "Not stored by the scan." : outcome.result === "review" ? "Stored, flagged “check location”." : "Stored and shown in the inbox."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
