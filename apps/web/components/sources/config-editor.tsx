"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ADAPTER_TYPES, parsePastedConfig } from "@job-radar/config";
import { TaskStatus } from "@/components/task-status";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import type { ProposalResponse } from "@/lib/api/contracts";
import { proposalFromTask, ProposalView } from "./proposal-view";

const PLACEHOLDER = `{ "version": 1, "adapter": "ashby", "config": { "board": "acme" }, "notes": "from my config tool" }

…or a bare config, with the adapter chosen above:
{ "board": "acme" }`;

/**
 * Paste config / config editor (docs/web-ui.md → Sources): an envelope or a bare config →
 * Validate & preview (POST /api/sources/:id/config?mode=validate) → Save (config_origin = external).
 * Browser configs: "Test in worker & save" starts a test_source task with saveOnPass.
 */
export function ConfigEditor({
  sourceId,
  initialAdapter,
  initialConfig,
  onSaved,
}: {
  sourceId: string;
  initialAdapter?: string | null;
  initialConfig?: unknown;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const [adapter, setAdapter] = useState<string>(initialAdapter ?? "");
  const [text, setText] = useState(initialConfig ? JSON.stringify(initialConfig, null, 2) : "");
  const [parseErrors, setParseErrors] = useState<{ path: string; message: string }[]>([]);
  const [proposal, setProposal] = useState<ProposalResponse | null>(null);
  const [validated, setValidated] = useState<string | null>(null);
  const [busy, setBusy] = useState<"validate" | "save" | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);

  const envelope = () => {
    const parsed = parsePastedConfig(text, adapter || undefined);
    if (!parsed.ok) {
      setParseErrors(parsed.errors);
      setProposal(null);
      return null;
    }
    setParseErrors([]);
    if (parsed.envelope.adapter !== adapter) setAdapter(parsed.envelope.adapter);
    return parsed.envelope;
  };

  async function submit(mode: "validate" | "save") {
    const env = envelope();
    if (!env) return;
    setBusy(mode);
    try {
      const r = await api.sources.config(sourceId, env, mode);
      setProposal(r);
      setValidated(mode === "validate" && !r.timedOut && r.ok !== false ? text + adapter : null);
      if (!r.timedOut && r.taskId) setTaskId(r.taskId);
      if (!r.timedOut && r.saved) {
        toast.success("Config saved", { description: `${sourceId} → ${env.adapter} (external)` });
        void qc.invalidateQueries({ queryKey: ["sources"] });
        void qc.invalidateQueries({ queryKey: ["companies"] });
        onSaved?.();
      }
    } catch (e) {
      toast.error(`Couldn't ${mode}: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  /** "Test in worker & save" finished: show the worker's run; only `saved` means it was saved. */
  function workerDone(status: string, result: unknown) {
    const r = proposalFromTask(result);
    if (r) setProposal(r);
    if (status === "succeeded" && r?.saved) {
      toast.success("Config saved", { description: `${sourceId} → ${adapter} (external), tested in the worker` });
      void qc.invalidateQueries({ queryKey: ["sources"] });
      void qc.invalidateQueries({ queryKey: ["companies"] });
      onSaved?.();
    } else if (status === "succeeded") {
      toast.error("Not saved: the worker's test run didn't pass", { description: "See the errors below." });
    } else {
      toast.error(`Worker test ${status}`);
    }
  }

  const isBrowser = adapter === "browser";
  const canSave = validated === text + adapter && proposal && !proposal.timedOut && (proposal.ok === true || (isBrowser && proposal.ok === null));

  return (
    <div className="grid gap-3">
      <div className="grid gap-1 sm:w-56">
        <Label htmlFor={`cfg-adapter-${sourceId}`}>Adapter</Label>
        <Select value={adapter} onValueChange={setAdapter}>
          <SelectTrigger id={`cfg-adapter-${sourceId}`} className="w-full">
            <SelectValue placeholder="From the envelope" />
          </SelectTrigger>
          <SelectContent>
            {ADAPTER_TYPES.map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`cfg-json-${sourceId}`}>Config JSON</Label>
        <Textarea
          id={`cfg-json-${sourceId}`}
          rows={9}
          className="font-mono text-xs"
          placeholder={PLACEHOLDER}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-invalid={parseErrors.length > 0 || undefined}
        />
        {parseErrors.length > 0 && (
          <ul className="text-sm text-destructive" role="alert">
            {parseErrors.map((e, i) => (
              <li key={i}>
                {e.path && <code className="mr-1 text-xs">{e.path}</code>}
                {e.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void submit("validate")} disabled={!text.trim() || busy !== null}>
          {busy === "validate" && <Loader2 aria-hidden className="animate-spin" />}
          Validate &amp; preview
        </Button>
        <Button onClick={() => void submit("save")} disabled={!canSave || busy !== null}>
          {busy === "save" && <Loader2 aria-hidden className="animate-spin" />}
          {isBrowser ? "Test in worker & save" : "Save"}
        </Button>
      </div>
      {proposal && <ProposalView proposal={proposal} />}
      {taskId && <TaskStatus key={taskId} taskId={taskId} onDone={workerDone} />}
    </div>
  );
}
