"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { ClipboardCopy, FlaskConical, Loader2, MoreHorizontal, Radar, Wrench } from "lucide-react";
import { toast } from "sonner";
import { TaskStatus } from "@/components/task-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import { hostOf } from "@/lib/format";
import type { ApiResponse, ProposalResponse } from "@/lib/api/contracts";
import { useStartTask, useUpdateSource } from "@/lib/query/hooks";
import { ConfigEditor } from "./config-editor";
import { proposalFromTask, ProposalView } from "./proposal-view";

type Source = Pick<
  ApiResponse<"GET /api/sources">["items"][number],
  "id" | "ownerName" | "url" | "adapter" | "status" | "enabled" | "lastError"
> & { adapterConfig?: unknown };
export type DetectResult = ApiResponse<"POST /api/sources/:id/detect">;

/** Inline detection (≤ the server budget) with Save, or Run in worker when it times out. */
export function DetectPanel({
  source,
  onSaved,
  initial,
}: {
  source: Pick<Source, "id" | "url">;
  onSaved?: () => void;
  /** A result already fetched by the caller (Add company runs detection right after creating). */
  initial?: DetectResult | null;
}) {
  const qc = useQueryClient();
  const start = useStartTask();
  const [result, setResult] = useState<DetectResult | null>(initial ?? null);
  const [busy, setBusy] = useState<"validate" | "save" | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);

  async function run(mode: "validate" | "save") {
    setBusy(mode);
    try {
      const r = await api.sources.detect(source.id, mode);
      setResult(r);
      if (r.saved) {
        toast.success("Config saved", { description: `${r.detection?.adapter} · ${r.jobCount} jobs` });
        void qc.invalidateQueries({ queryKey: ["sources"] });
        void qc.invalidateQueries({ queryKey: ["companies"] });
        onSaved?.();
      }
    } catch (e) {
      toast.error(`Detection failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  const config = result?.detection?.config as Record<string, unknown> | undefined;
  const board = config ? Object.values(config).find((v) => typeof v === "string") : undefined;
  return (
    <div className="grid gap-3">
      {!result && !busy && (
        <Button variant="outline" onClick={() => void run("validate")} disabled={!source.url}>
          <Radar aria-hidden /> Detect from {hostOf(source.url) || "the career URL"}
        </Button>
      )}
      {busy === "validate" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Detecting…
        </p>
      )}
      {result && (
        <div role="status" className="rounded-md border p-3 text-sm">
          {result.timedOut ? (
            <p>Detection took longer than this server allows.</p>
          ) : result.detection && result.verified ? (
            <p>
              <span className="font-medium capitalize">{result.detection.adapter}</span> board <code>{String(board ?? "")}</code> found, {result.jobCount} jobs.
              {result.saved && " Saved."}
            </p>
          ) : (
            <p>Nothing detected. {result.note}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {result?.detection && result.verified && !result.saved && (
          <Button onClick={() => void run("save")} disabled={busy !== null}>
            {busy === "save" && <Loader2 aria-hidden className="animate-spin" />}
            Save
          </Button>
        )}
        {result && !result.saved && (
          <Button
            variant="outline"
            disabled={start.isPending || !!taskId}
            onClick={() => start.mutate({ type: "detect", payload: { sourceId: source.id } }, { onSuccess: (r) => setTaskId(r.task.id) })}
          >
            Run in worker
          </Button>
        )}
      </div>
      {taskId && <TaskStatus taskId={taskId} onDone={(s) => s === "succeeded" && onSaved?.()} />}
    </div>
  );
}

function TestPanel({ source }: { source: Source }) {
  const start = useStartTask();
  const [result, setResult] = useState<ProposalResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [workerRunning, setWorkerRunning] = useState(false);

  async function run() {
    setBusy(true);
    try {
      setResult(await api.sources.test(source.id));
    } catch (e) {
      toast.error(`Test failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  const needsWorker = source.adapter === "browser" || (result && (result.timedOut || result.ok === null));
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {source.adapter !== "browser" && (
          <Button variant="outline" onClick={() => void run()} disabled={busy}>
            {busy ? <Loader2 aria-hidden className="animate-spin" /> : <FlaskConical aria-hidden />}
            {result ? "Run again" : "Run the current config"}
          </Button>
        )}
        {needsWorker && (
          <Button
            variant="outline"
            disabled={start.isPending || workerRunning}
            onClick={() =>
              start.mutate(
                { type: "test_source", payload: { sourceId: source.id } },
                {
                  onSuccess: (r) => {
                    setTaskId(r.task.id);
                    setWorkerRunning(true);
                  },
                },
              )
            }
          >
            {workerRunning && <Loader2 aria-hidden className="animate-spin" />}
            {taskId && !workerRunning ? "Test in worker again" : "Test in worker"}
          </Button>
        )}
      </div>
      {result && <ProposalView proposal={result} />}
      {taskId && (
        <TaskStatus
          key={taskId}
          taskId={taskId}
          onDone={(_status, r) => {
            // The worker's run replaces the inline "needs a worker" result.
            const p = proposalFromTask(r);
            if (p) setResult(p);
            setWorkerRunning(false);
          }}
        />
      )}
    </div>
  );
}

function MarkManualDialog({ source, open, onOpenChange }: { source: Source; open: boolean; onOpenChange: (o: boolean) => void }) {
  const update = useUpdateSource(source.id);
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark {source.ownerName} as manual</DialogTitle>
          <DialogDescription>Manual sources aren&apos;t scanned. Say why, so you remember later.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1">
          <Label htmlFor={`manual-${source.id}`}>Reason</Label>
          <Textarea id={`manual-${source.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. needs a login, LinkedIn only, CAPTCHA" />
        </div>
        <DialogFooter>
          <Button
            disabled={!reason.trim() || update.isPending}
            onClick={() =>
              update.mutate(
                { status: "manual", notes: reason.trim() },
                {
                  onSuccess: () => {
                    toast.success(`${source.ownerName} marked manual`);
                    onOpenChange(false);
                  },
                },
              )
            }
          >
            Mark manual
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Actions for one source (board card, source detail, company detail). */
export function SourceActions({ source, showDetailLink = true }: { source: Source; showDetailLink?: boolean }) {
  const update = useUpdateSource(source.id);
  const [dialog, setDialog] = useState<"detect" | "test" | "paste" | "manual" | null>(null);
  const close = () => setDialog(null);

  async function copyForTool() {
    const payload = { sourceId: source.id, ownerName: source.ownerName, url: source.url, lastError: source.lastError };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      toast.success("Copied for the config tool");
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => setDialog("detect")} disabled={!source.url}>
        <Radar aria-hidden /> Detect
      </Button>
      {source.adapter && (
        <Button size="sm" variant="outline" onClick={() => setDialog("test")}>
          <FlaskConical aria-hidden /> Test
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => setDialog("paste")}>
        <Wrench aria-hidden /> Paste config
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" aria-label={`More actions for ${source.ownerName}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => update.mutate({ enabled: !source.enabled }, { onSuccess: () => toast.success(source.enabled ? "Disabled" : "Enabled") })}>
            {source.enabled ? "Disable" : "Enable"}
          </DropdownMenuItem>
          {source.status === "manual" ? (
            <DropdownMenuItem onClick={() => update.mutate({ status: "unconfigured" }, { onSuccess: () => toast.success("No longer manual") })}>Unmark manual</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setDialog("manual")}>Mark manual…</DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => void copyForTool()}>
            <ClipboardCopy aria-hidden /> Copy for config tool
          </DropdownMenuItem>
          {showDetailLink && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={`/sources/${source.id}`}>Open source</Link>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "detect"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Detect {source.ownerName}</DialogTitle>
            <DialogDescription>Looks for a known ATS board on the career page. Nothing is saved until you click Save.</DialogDescription>
          </DialogHeader>
          {dialog === "detect" && <DetectPanel source={source} onSaved={close} />}
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "test"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Test {source.ownerName}</DialogTitle>
            <DialogDescription>Runs the current {source.adapter} config and previews the first 20 jobs with filter results.</DialogDescription>
          </DialogHeader>
          {dialog === "test" && <TestPanel source={source} />}
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "paste"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Paste config for {source.ownerName}</DialogTitle>
            <DialogDescription>An envelope from your config tool, or a bare config with the adapter chosen below. Validate, check the preview, then save.</DialogDescription>
          </DialogHeader>
          {dialog === "paste" && <ConfigEditor sourceId={source.id} initialAdapter={source.adapter} onSaved={close} />}
        </DialogContent>
      </Dialog>
      <MarkManualDialog source={source} open={dialog === "manual"} onOpenChange={(o) => !o && close()} />
    </div>
  );
}
