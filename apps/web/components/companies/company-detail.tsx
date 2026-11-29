"use client";

import { useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, ArrowLeft, Plus } from "lucide-react";
import { useApplicationDrawer } from "@/components/applications/application-drawer";
import { toast } from "sonner";
import { StatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { SourceActions } from "@/components/sources/source-actions";
import { TimeAgo } from "@/components/time-ago";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ApiResponse } from "@/lib/api/contracts";
import { CompanyPatchBody } from "@/lib/api/contracts";
import { APP_STATUS_LABEL } from "@/lib/app-status";
import { formatDate, hostOf } from "@/lib/format";
import { useCompany, useJobs, useUpdateCompany } from "@/lib/query/hooks";

type Detail = ApiResponse<"GET /api/companies/:id">;
type Company = Detail["company"];

const FIELDS = [
  { key: "name", label: "Name" },
  { key: "careerUrl", label: "Career page URL", type: "url" },
  { key: "linkedinUrl", label: "LinkedIn URL", type: "url" },
  { key: "size", label: "Size" },
  { key: "interest", label: "Interest" },
  { key: "recruiterContact", label: "Recruiter contact" },
  { key: "techContact", label: "Tech contact" },
] as const;
type FieldKey = (typeof FIELDS)[number]["key"] | "personalLetter" | "notes";

function CompanyForm({ company }: { company: Company }) {
  const update = useUpdateCompany(company.id);
  const initial = Object.fromEntries(
    [...FIELDS.map((f) => f.key), "personalLetter", "notes"].map((k) => [k, (company[k as keyof Company] as string | null) ?? ""]),
  ) as Record<FieldKey, string>;
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const changed = (Object.keys(values) as FieldKey[]).filter((k) => values[k] !== initial[k]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const patch = Object.fromEntries(changed.map((k) => [k, values[k]]));
    const parsed = CompanyPatchBody.safeParse(patch);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    update.mutate(patch, {
      onSuccess: () =>
        toast.success("Saved", {
          description: changed.includes("careerUrl") ? "The career URL changed: the source was reset and needs Detect or a config." : undefined,
        }),
    });
  }

  const input = (k: FieldKey) => ({
    id: `cf-${k}`,
    value: values[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [k]: e.target.value })),
    "aria-invalid": !!errors[k] || undefined,
  });

  return (
    <form onSubmit={save} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="grid gap-1">
            <Label htmlFor={`cf-${f.key}`}>{f.label}</Label>
            <Input type={"type" in f ? f.type : "text"} {...input(f.key)} />
            {errors[f.key] && <p className="text-xs text-destructive">{errors[f.key]}</p>}
          </div>
        ))}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="cf-personalLetter">Personal letter</Label>
        <Textarea rows={6} {...input("personalLetter")} />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="cf-notes">Notes</Label>
        <Textarea rows={3} {...input("notes")} />
      </div>
      <Button type="submit" className="justify-self-start" disabled={!changed.length || update.isPending}>
        Save changes
      </Button>
    </form>
  );
}

function JobList({ companyId, state }: { companyId: string; state: "open" | "closed" }) {
  const jobs = useJobs({ companyId, state, pageSize: 100, sort: "firstSeen" });
  if (jobs.isPending) return <ListSkeleton rows={3} className="h-6" />;
  if (jobs.isError) return <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />;
  if (!jobs.data.items.length) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {jobs.data.items.map((j) => (
        <li key={j.id} className="flex flex-wrap items-baseline justify-between gap-2">
          <a href={j.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
            {j.title}
          </a>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">{j.triage}</Badge>
            <TimeAgo date={state === "closed" ? j.closedAt : j.firstSeenAt} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CompanyDetail({ id }: { id: string }) {
  const q = useCompany(id);
  const update = useUpdateCompany(id);
  const { openApplication, newApplication } = useApplicationDrawer();
  if (q.isPending) return <ListSkeleton rows={4} className="h-24" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { company, sources, applications, jobs } = q.data;

  return (
    <>
      <Link href="/companies" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft aria-hidden className="size-4" /> Companies
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={company.name} description={`${hostOf(company.careerUrl) || "No career page"} · ${jobs.open} open jobs · ${applications.length} applications`} />
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline">
              {company.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
              {company.archived ? "Unarchive" : "Archive"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{company.archived ? "Unarchive" : "Archive"} {company.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                {company.archived ? "Its sources will be scanned again." : "Archived companies aren't scanned and are hidden from lists. Nothing is deleted."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => update.mutate({ archived: !company.archived }, { onSuccess: () => toast.success(company.archived ? "Unarchived" : "Archived") })}>
                {company.archived ? "Unarchive" : "Archive"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Card>
          <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
          <CardContent>
            <CompanyForm key={company.updatedAt} company={company} />
          </CardContent>
        </Card>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader><CardTitle className="text-base">Sources</CardTitle></CardHeader>
            <CardContent className="grid gap-4">
              {sources.length === 0 && <p className="text-sm text-muted-foreground">No sources.</p>}
              {sources.map((s) => (
                <div key={s.id} className="grid gap-2 border-b pb-4 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/sources/${s.id}`} className="font-medium underline-offset-4 hover:underline">{s.id}</Link>
                    <StatusBadge status={s.status} />
                    {s.adapter && <Badge variant="secondary">{s.adapter}</Badge>}
                  </div>
                  {s.lastError && <p className="font-mono text-[11px] break-words text-muted-foreground">{s.lastError}</p>}
                  <SourceActions source={s} />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Applications</CardTitle>
              <Button size="sm" variant="outline" onClick={() => newApplication({ companyId: company.id, companyName: company.name })}>
                <Plus aria-hidden /> Add
              </Button>
            </CardHeader>
            <CardContent>
              {applications.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {applications.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => openApplication(a.id)}
                        className="flex w-full flex-wrap items-baseline justify-between gap-2 rounded-md px-1 py-0.5 text-left hover:bg-muted"
                      >
                        <span>{a.position}</span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {a.needFollowUp && <Badge variant="secondary">follow up</Badge>}
                          <Badge variant="outline">{APP_STATUS_LABEL[a.status]}</Badge>
                          {formatDate(a.appliedOn)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle className="text-base">Open jobs ({jobs.open})</CardTitle></CardHeader>
        <CardContent>
          <JobList companyId={company.id} state="open" />
          {jobs.closed > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">Closed jobs ({jobs.closed})</summary>
              <div className="mt-2">
                <JobList companyId={company.id} state="closed" />
              </div>
            </details>
          )}
        </CardContent>
      </Card>
    </>
  );
}
