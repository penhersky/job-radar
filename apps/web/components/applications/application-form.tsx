"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApplicationPatchBody, ManualApplicationBody, type ApiResponse, type ApplicationPatch, type ManualApplication } from "@/lib/api/contracts";
import { APP_STATUS_LABEL, APP_STATUS_ORDER, type AppStatus } from "@/lib/app-status";
import { CompanyPicker } from "./company-picker";

export type ApplicationRow = ApiResponse<"GET /api/applications/:id">;

const TEXT_KEYS = [
  "position",
  "jobLink",
  "appliedOn",
  "verdict",
  "resource",
  "targetSalary",
  "contactPerson",
  "startDate",
  "prescreeningDate",
  "hrCallDate",
  "techInterviewDate",
  "notes",
] as const;
type TextKey = (typeof TEXT_KEYS)[number];

export type FormValues = Record<TextKey, string> & {
  companyId: string | null;
  companyName: string;
  status: AppStatus;
  needFollowUp: boolean;
  hasTestTask: boolean;
};

/** Prefill for a new application (e.g. from a company page). */
export type ApplicationPrefill = Partial<FormValues>;

export function valuesFromRow(row: ApplicationRow): FormValues {
  const text = Object.fromEntries(TEXT_KEYS.map((k) => [k, (row[k] as string | null) ?? ""])) as Record<TextKey, string>;
  return { ...text, companyId: row.companyId, companyName: row.companyName, status: row.status, needFollowUp: row.needFollowUp, hasTestTask: row.hasTestTask };
}

export function emptyValues(today: string, prefill: ApplicationPrefill = {}): FormValues {
  const text = Object.fromEntries(TEXT_KEYS.map((k) => [k, ""])) as Record<TextKey, string>;
  return { ...text, appliedOn: today, companyId: null, companyName: "", status: "applied", needFollowUp: false, hasTestTask: false, ...prefill };
}

const KEYS = [...TEXT_KEYS, "companyId", "companyName", "status", "needFollowUp", "hasTestTask"] as const;

/** Only the changed fields; a company change always carries both id and name. */
export function diffValues(initial: FormValues, values: FormValues): ApplicationPatch {
  const patch: Record<string, unknown> = {};
  for (const k of KEYS) if (values[k] !== initial[k]) patch[k] = values[k];
  if ("companyId" in patch || "companyName" in patch) Object.assign(patch, { companyId: values.companyId, companyName: values.companyName });
  return patch as ApplicationPatch;
}

const issuesToErrors = (issues: readonly { path: PropertyKey[]; message: string }[]) =>
  Object.fromEntries(issues.map((i) => [String(i.path[0] ?? "form"), i.message]));

const STAGE_DATES = [
  ["prescreeningDate", "Prescreening"],
  ["hrCallDate", "HR / recruiter call"],
  ["techInterviewDate", "Tech interview"],
  ["startDate", "Start date"],
] as const;

/**
 * The application editor (drawer body). In `edit` mode it sends only the changed fields; in `new`
 * mode the whole manual application. Validation uses the same zod schemas as the route handlers.
 */
export function ApplicationForm({
  initial,
  extra,
  mode,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: FormValues;
  extra?: Record<string, string>;
  mode: "edit" | "new";
  pending: boolean;
  onSubmit: (body: ApplicationPatch | ManualApplication) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const patch = diffValues(initial, values);
  const dirty = Object.keys(patch).length > 0;
  const set = <K extends keyof FormValues>(k: K, v: FormValues[K]) => setValues((s) => ({ ...s, [k]: v }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "edit") {
      const parsed = ApplicationPatchBody.safeParse(patch);
      if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
      setErrors({});
      onSubmit(patch);
    } else {
      const { companyId, ...rest } = values;
      const body: ManualApplication = { ...rest, ...(companyId ? { companyId } : {}) };
      const parsed = ManualApplicationBody.safeParse(body);
      if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
      setErrors({});
      onSubmit(body);
    }
  }

  const field = (k: TextKey) => ({
    id: `af-${k}`,
    value: values[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value),
    "aria-invalid": !!errors[k] || undefined,
  });
  const err = (k: string) => (errors[k] ? <p className="text-xs text-destructive">{errors[k]}</p> : null);

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-1">
        <Label htmlFor="af-company">Company</Label>
        <CompanyPicker
          id="af-company"
          allowCreate
          value={values.companyName ? { companyId: values.companyId, companyName: values.companyName } : null}
          onChange={(v) => setValues((s) => ({ ...s, companyId: v?.companyId ?? null, companyName: v?.companyName ?? "" }))}
          invalid={!!errors.companyName}
        />
        {err("companyName")}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="af-position">Position</Label>
        <Input {...field("position")} />
        {err("position")}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="af-jobLink">Job link</Label>
        <div className="flex gap-2">
          <Input type="url" placeholder="https://…" {...field("jobLink")} />
          {/^https?:\/\//i.test(values.jobLink) && (
            <Button asChild size="icon" variant="outline" aria-label="Open the posting">
              <a href={values.jobLink} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden />
              </a>
            </Button>
          )}
        </div>
        {err("jobLink")}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor="af-status">Status</Label>
          <Select value={values.status} onValueChange={(v) => set("status", v as AppStatus)}>
            <SelectTrigger id="af-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {APP_STATUS_ORDER.map((s) => (
                <SelectItem key={s} value={s}>
                  {APP_STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="af-appliedOn">Applied on</Label>
          <Input type="date" {...field("appliedOn")} />
          {err("appliedOn")}
        </div>
        <div className="grid gap-1">
          <Label htmlFor="af-resource">Resource</Label>
          <Input placeholder="Company site, LinkedIn, Email…" {...field("resource")} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="af-verdict">Verdict</Label>
          <Input placeholder="Not bad, Skip…" {...field("verdict")} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="af-targetSalary">Target salary</Label>
          <Input {...field("targetSalary")} />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="af-contactPerson">Contact person</Label>
          <Input {...field("contactPerson")} />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Label className="font-normal">
          <Checkbox checked={values.needFollowUp} onCheckedChange={(c) => set("needFollowUp", c === true)} /> Needs follow-up
        </Label>
        <Label className="font-normal">
          <Checkbox checked={values.hasTestTask} onCheckedChange={(c) => set("hasTestTask", c === true)} /> Has a test task
        </Label>
      </div>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Stage dates</legend>
        {STAGE_DATES.map(([k, label]) => (
          <div key={k} className="grid gap-1">
            <Label htmlFor={`af-${k}`}>{label}</Label>
            <Input type="date" {...field(k)} />
            {err(k)}
          </div>
        ))}
      </fieldset>
      <div className="grid gap-1">
        <Label htmlFor="af-notes">Notes</Label>
        <Textarea rows={4} {...field("notes")} />
      </div>
      {extra && Object.keys(extra).length > 0 && (
        <section className="grid gap-1">
          <h3 className="text-sm font-medium">From the sheet (read-only)</h3>
          <dl className="space-y-1 rounded-md bg-muted p-3 text-sm">
            {Object.entries(extra).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[8rem_1fr] gap-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {err("form")}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending || (mode === "edit" && !dirty)}>
          {mode === "new" ? "Add application" : "Save"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
