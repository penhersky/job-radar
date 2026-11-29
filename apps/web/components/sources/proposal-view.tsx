"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ProposalResponse } from "@/lib/api/contracts";
import { cn } from "@/lib/utils";

const FILTER_TONE: Record<string, string> = {
  pass: "text-emerald-700 dark:text-emerald-400",
  review: "text-amber-700 dark:text-amber-400",
  reject: "text-muted-foreground",
};

export type TestSourceTaskResult = Extract<ProposalResponse, { ok: unknown }> & { saved?: boolean };

/** A finished `test_source` task's result (the worker's proposal + `saved`), or null if it has none. */
export function proposalFromTask(result: unknown): TestSourceTaskResult | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  return "ok" in r && Array.isArray(r.preview) && Array.isArray(r.errors) ? (result as TestSourceTaskResult) : null;
}

/** Proposal from proposeConfig (Test, Paste config): errors with paths, summary, preview table. */
export function ProposalView({ proposal }: { proposal: ProposalResponse }) {
  if (proposal.timedOut) {
    return (
      <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
        The test run took longer than this server allows. Run it in the worker instead.
      </p>
    );
  }
  const p = proposal;
  return (
    <div className="grid gap-3" role="status" aria-live="polite">
      <div className={cn("flex items-start gap-2 rounded-md border p-3 text-sm", p.ok ? "border-emerald-600/40 bg-emerald-600/5" : p.ok === null ? "border-sky-500/40 bg-sky-500/5" : "border-destructive/40 bg-destructive/5")}>
        {p.ok ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />}
        <div className="min-w-0 space-y-1">
          <p className="font-medium">
            {p.ok
              ? `Valid: ${p.count} jobs found${p.matching ? ` · ${p.matching.pass} pass · ${p.matching.review} to check · ${p.matching.reject} rejected by filters` : ""}`
              : p.ok === null
                ? "This config needs a test in the worker (browser adapter)."
                : "Rejected"}
          </p>
          {p.errors.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-destructive">
              {p.errors.map((e, i) => (
                <li key={i}>
                  {e.path && <code className="mr-1 rounded bg-destructive/10 px-1 text-xs">{e.path}</code>}
                  {e.message}
                </li>
              ))}
            </ul>
          )}
          {p.validation && !p.validation.ok && p.validation.errors.length > 0 && p.errors.length === 0 && (
            <p className="text-destructive">{p.validation.errors.join("; ")}</p>
          )}
        </div>
      </div>
      {p.preview.length > 0 && (
        <div className="max-h-80 overflow-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Filter</TableHead>
                <TableHead>Title</TableHead>
                <TableHead className="hidden sm:table-cell">Location</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.preview.map((j, i) => (
                <TableRow key={i}>
                  <TableCell className={cn("text-xs font-medium", FILTER_TONE[j.filter ?? ""])}>{j.filter ?? "–"}</TableCell>
                  <TableCell className="whitespace-normal">
                    <a href={j.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                      {j.title}
                    </a>
                  </TableCell>
                  <TableCell className="hidden whitespace-normal text-muted-foreground sm:table-cell">
                    {j.location ?? "–"} {j.workplace !== "unknown" && <Badge variant="outline">{j.workplace}</Badge>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {p.preview.length > 0 && p.count > p.preview.length && <p className="text-xs text-muted-foreground">First {p.preview.length} of {p.count}.</p>}
    </div>
  );
}
