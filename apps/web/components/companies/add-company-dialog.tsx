"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfigEditor } from "@/components/sources/config-editor";
import { DetectPanel, type DetectResult } from "@/components/sources/source-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, ApiError } from "@/lib/api/client";
import { CreateCompanyBody } from "@/lib/api/contracts";
import { KNOWN_INTERESTS, KNOWN_SIZES } from "./company-options";

const NONE = "none";
type Created = { id: string; sourceId: string; careerUrl: string | null };

/**
 * Add company: name, career URL, LinkedIn, size, interest → creates the company and its source →
 * runs detection inline → Save the detected board, or paste a config.
 */
export function AddCompanyDialog() {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", careerUrl: "", linkedinUrl: "", size: NONE, interest: NONE });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [detect, setDetect] = useState<DetectResult | null>(null);
  const [paste, setPaste] = useState(false);

  const reset = () => {
    setForm({ name: "", careerUrl: "", linkedinUrl: "", size: NONE, interest: NONE });
    setErrors({});
    setCreated(null);
    setDetect(null);
    setPaste(false);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      name: form.name,
      careerUrl: form.careerUrl,
      linkedinUrl: form.linkedinUrl,
      size: form.size === NONE ? null : form.size,
      interest: form.interest === NONE ? null : form.interest,
    };
    const parsed = CreateCompanyBody.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const r = await api.companies.create(body);
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["sources"] });
      toast.success(`${parsed.data.name} added`);
      // Detect before switching views, so the panel opens with the result.
      if (parsed.data.careerUrl && !/linkedin\.com/i.test(parsed.data.careerUrl)) {
        setDetect(await api.sources.detect(r.sourceId, "validate").catch(() => null));
      }
      setCreated({ ...r, careerUrl: parsed.data.careerUrl ?? null });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setErrors({ name: e.message });
      else toast.error(`Couldn't add the company: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
    "aria-invalid": !!errors[key] || undefined,
    "aria-describedby": errors[key] ? `err-${key}` : undefined,
  });
  const err = (key: string) => errors[key] && <p id={`err-${key}`} className="text-xs text-destructive">{errors[key]}</p>;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden /> Add company
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{created ? form.name : "Add company"}</DialogTitle>
          <DialogDescription>
            {created ? "The company and its source are saved. Configure the source now or later from Sources." : "Creates the company and its source, then looks for its job board."}
          </DialogDescription>
        </DialogHeader>
        {!created ? (
          <form onSubmit={submit} className="grid gap-3" noValidate>
            <div className="grid gap-1">
              <Label htmlFor="ac-name">Name</Label>
              <Input id="ac-name" required autoFocus {...field("name")} />
              {err("name")}
            </div>
            <div className="grid gap-1">
              <Label htmlFor="ac-career">Career page URL</Label>
              <Input id="ac-career" type="url" inputMode="url" placeholder="https://jobs.ashbyhq.com/acme" {...field("careerUrl")} />
              {err("careerUrl")}
            </div>
            <div className="grid gap-1">
              <Label htmlFor="ac-linkedin">LinkedIn URL</Label>
              <Input id="ac-linkedin" type="url" inputMode="url" {...field("linkedinUrl")} />
              {err("linkedinUrl")}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1">
                <Label htmlFor="ac-size">Size</Label>
                <Select value={form.size} onValueChange={(v) => setForm((f) => ({ ...f, size: v }))}>
                  <SelectTrigger id="ac-size" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>–</SelectItem>
                    {KNOWN_SIZES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="ac-interest">Interest</Label>
                <Select value={form.interest} onValueChange={(v) => setForm((f) => ({ ...f, interest: v }))}>
                  <SelectTrigger id="ac-interest" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>–</SelectItem>
                    {KNOWN_INTERESTS.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 aria-hidden className="animate-spin" />}
                {busy ? "Adding and detecting…" : "Add"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="grid gap-4">
            {created.careerUrl ? (
              <DetectPanel source={{ id: created.sourceId, url: created.careerUrl }} initial={detect} />
            ) : (
              <p className="text-sm text-muted-foreground">No career URL, so the source is marked manual.</p>
            )}
            {paste ? (
              <ConfigEditor sourceId={created.sourceId} />
            ) : (
              <Button variant="outline" onClick={() => setPaste(true)} className="justify-self-start">
                Paste config
              </Button>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => router.push(`/companies/${created.id}`)}>
                Open company
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
