"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, Send } from "lucide-react";
import { toast } from "sonner";
import { useApplicationDrawer } from "@/components/applications/application-drawer";
import { ScoreBadge, StatusBadge, WorkplaceBadge } from "@/components/badges";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { useJob, useUpdateJob } from "@/lib/query/hooks";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** Job detail side sheet: description, score detail, timestamps, links and a notes editor. */
export function JobSheet({ jobId, onClose }: { jobId: string | null; onClose: () => void }) {
  const job = useJob(jobId);
  const j = job.data;
  const detail = j?.scoreDetail as { summary?: string } | null | undefined;

  return (
    <Sheet open={!!jobId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{j?.title ?? "Job"}</SheetTitle>
          <SheetDescription>{j ? `${j.companyName}${j.location ? ` · ${j.location}` : ""}` : "Loading…"}</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-6">
          {job.isPending ? (
            <ListSkeleton rows={4} className="h-8" />
          ) : job.isError ? (
            <ErrorState error={job.error} onRetry={() => void job.refetch()} />
          ) : j ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <ScoreBadge score={j.score} summary={detail?.summary} />
                <StatusBadge status={j.state} />
                <Badge variant="secondary">{j.triage}</Badge>
                <WorkplaceBadge workplace={j.workplace} />
                {j.filter === "review" && <Badge variant="outline">check location</Badge>}
                {j.applied && <Badge variant="outline">applied</Badge>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <a href={j.url} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden /> Open posting
                  </a>
                </Button>
                {j.companyId && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/companies/${j.companyId}`}>Company</Link>
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link href={`/sources/${j.sourceId}`}>Source</Link>
                </Button>
                <ApplicationButton jobId={j.id} applicationId={j.applicationId} />
              </div>
              <dl className="space-y-1.5">
                {j.department && <Row label="Department">{j.department}</Row>}
                {j.employmentType && <Row label="Type">{j.employmentType}</Row>}
                {j.salary && <Row label="Salary">{j.salary}</Row>}
                <Row label="Filter">{j.filterReason || j.filter}</Row>
                <Row label="Posted">{j.postedAt ? formatDateTime(j.postedAt) : "–"}</Row>
                <Row label="First seen">{formatDateTime(j.firstSeenAt)}</Row>
                <Row label="Last seen">{formatDateTime(j.lastSeenAt)}</Row>
                {j.closedAt && <Row label="Closed">{formatDateTime(j.closedAt)}</Row>}
                {j.notifiedAt && <Row label="Notified">{formatDateTime(j.notifiedAt)}</Row>}
              </dl>
              {detail?.summary && <p className="rounded-md bg-muted p-3 text-sm">{detail.summary}</p>}
              <NotesForm key={`${j.id}:${j.notes ?? ""}`} jobId={j.id} initial={j.notes ?? ""} />
              {j.descriptionText && (
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">Description</h3>
                  <p className="text-sm whitespace-pre-line text-muted-foreground">{j.descriptionText}</p>
                </section>
              )}
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** "Open application" when the job has one, otherwise "Apply" (a draft, then the drawer). */
function ApplicationButton({ jobId, applicationId }: { jobId: string; applicationId: string | null }) {
  const qc = useQueryClient();
  const { openApplication } = useApplicationDrawer();
  const [pending, setPending] = useState(false);
  if (applicationId) {
    return (
      <Button size="sm" variant="outline" onClick={() => openApplication(applicationId)}>
        <FileText aria-hidden /> Open application
      </Button>
    );
  }
  async function apply() {
    setPending(true);
    try {
      const { id } = await api.applications.createFromJob(jobId);
      void qc.invalidateQueries({ queryKey: ["jobs"] });
      void qc.invalidateQueries({ queryKey: ["applications"] });
      openApplication(id);
    } catch (e) {
      toast.error(`Couldn't apply: ${(e as Error).message}`);
    } finally {
      setPending(false);
    }
  }
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => void apply()}>
      <Send aria-hidden /> Apply
    </Button>
  );
}

function NotesForm({ jobId, initial }: { jobId: string; initial: string }) {
  const update = useUpdateJob();
  const [notes, setNotes] = useState(initial);
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate({ id: jobId, notes: notes.trim() || null }, { onSuccess: () => toast.success("Notes saved") });
      }}
    >
      <Label htmlFor="job-notes">Notes</Label>
      <Textarea id="job-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
      <Button type="submit" size="sm" className="justify-self-start" disabled={update.isPending || notes === initial}>
        Save notes
      </Button>
    </form>
  );
}
