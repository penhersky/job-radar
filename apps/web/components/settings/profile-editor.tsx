"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ProfileSchema, type Profile } from "@job-radar/config";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api/client";
import { useSaveSetting } from "@/lib/query/hooks";
import {
  draftFromProfile,
  issuesToFieldErrors,
  LIST_FIELDS,
  profileFromDraft,
  regexLineErrors,
  type FiltersDraft,
  type ListKey,
} from "@/lib/settings-form";
import { TryIt } from "./try-it";

const SECTIONS: { title: string; keys: ListKey[] }[] = [
  { title: "Titles", keys: ["titleInclude", "titleExclude", "searchTerms"] },
  { title: "Location", keys: ["locationAccept", "locationReject", "restrictedRegions", "allowCities"] },
  { title: "Companies", keys: ["skipInterestLevels"] },
];

function FieldErrors({ id, errors }: { id: string; errors?: string[] }) {
  if (!errors?.length) return null;
  return (
    <ul id={id} className="space-y-0.5 text-xs text-destructive">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}

function SwitchRow({ id, label, help, checked, onChange }: { id: string; label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} onCheckedChange={onChange} className="mt-0.5" />
      <div className="grid gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
      </div>
    </div>
  );
}

/**
 * Settings → Filters (`settings.profile`) next to the live Try it box. Regexes are checked per line
 * as you type, the whole profile with `ProfileSchema` before saving, and the server's 400 issues are
 * mapped back onto the fields. The next scan uses the saved profile.
 */
export function ProfileEditor({ profile }: { profile: Profile }) {
  const initial = useMemo(() => draftFromProfile(profile), [profile]);
  const [draft, setDraft] = useState<FiltersDraft>(initial);
  const [serverErrors, setServerErrors] = useState<Record<string, string[]>>({});
  const save = useSaveSetting();

  const merged = useMemo(() => profileFromDraft(profile, draft), [profile, draft]);
  const parsed = useMemo(() => ProfileSchema.safeParse(merged), [merged]);
  const lineErrors = useMemo(
    () => Object.fromEntries(LIST_FIELDS.filter((f) => f.regex).map((f) => [f.key, regexLineErrors(draft.lists[f.key])])) as Partial<Record<ListKey, string[]>>,
    [draft.lists],
  );
  const schemaErrors = useMemo(
    () => (parsed.success ? {} : issuesToFieldErrors(parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })))),
    [parsed],
  );
  // Per-line regex errors are clearer than the schema's "item n" for the same problem.
  const errorsFor = (k: string) => {
    const line = lineErrors[k as ListKey];
    return [...(line?.length ? line : (schemaErrors[k] ?? [])), ...(serverErrors[k] ?? [])];
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const filters = parsed.success ? parsed.data.filters : merged.filters;

  const setList = (k: ListKey, v: string) => {
    setDraft((d) => ({ ...d, lists: { ...d.lists, [k]: v } }));
    setServerErrors((e) => ({ ...e, [k]: [] }));
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed.success) return;
    save.mutate(
      { key: "profile", value: parsed.data },
      {
        onSuccess: () => {
          setServerErrors({});
          toast.success("Filters saved", { description: "The next scan uses them." });
        },
        onError: (err) => {
          const issues = err instanceof ApiError ? (err.body as { issues?: { path: string; message: string }[] } | undefined)?.issues : undefined;
          if (issues) setServerErrors(issuesToFieldErrors(issues));
          toast.error(`Couldn't save the filters: ${err.message}`);
        },
      },
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
          <CardDescription>The rule filter every scan applies before a job is stored. Patterns are case-insensitive regexes, one per line.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-6">
            {SECTIONS.map((s) => (
              <fieldset key={s.title} className="grid gap-4">
                <legend className="mb-1 text-sm font-semibold">{s.title}</legend>
                {s.keys.map((k) => {
                  const f = LIST_FIELDS.find((x) => x.key === k)!;
                  const errs = errorsFor(k);
                  const rows = Math.min(10, Math.max(3, draft.lists[k].split("\n").length + 1));
                  return (
                    <div key={k} className="grid gap-1">
                      <Label htmlFor={`pf-${k}`}>{f.label}</Label>
                      <Textarea
                        id={`pf-${k}`}
                        rows={rows}
                        spellCheck={false}
                        className="font-mono text-sm"
                        value={draft.lists[k]}
                        onChange={(e) => setList(k, e.target.value)}
                        aria-invalid={errs.length > 0 || undefined}
                        aria-describedby={`pf-${k}-help${errs.length ? ` pf-${k}-err` : ""}`}
                      />
                      <p id={`pf-${k}-help`} className="text-xs text-muted-foreground">{f.help}</p>
                      <FieldErrors id={`pf-${k}-err`} errors={errs} />
                    </div>
                  );
                })}
              </fieldset>
            ))}

            <fieldset className="grid gap-4">
              <legend className="mb-1 text-sm font-semibold">Scoring</legend>
              <SwitchRow
                id="pf-scoring"
                label="LLM scoring"
                help="Scores new jobs with the candidate profile (in-app AI arrives in M6; until then this does nothing)."
                checked={draft.scoringEnabled}
                onChange={(v) => setDraft((d) => ({ ...d, scoringEnabled: v }))}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                {(
                  [
                    ["minScoreToNotify", "Min score to notify", 0, 100],
                    ["maxCallsPerRun", "Max scoring calls per run", 0, 500],
                  ] as const
                ).map(([k, label, min, max]) => (
                  <div key={k} className="grid gap-1">
                    <Label htmlFor={`pf-${k}`}>{label}</Label>
                    <Input
                      id={`pf-${k}`}
                      type="number"
                      inputMode="numeric"
                      min={min}
                      max={max}
                      value={draft[k]}
                      onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                      aria-invalid={errorsFor(k).length > 0 || undefined}
                    />
                    <FieldErrors id={`pf-${k}-err`} errors={errorsFor(k)} />
                  </div>
                ))}
              </div>
            </fieldset>

            <fieldset className="grid gap-4">
              <legend className="mb-1 text-sm font-semibold">Telegram digest</legend>
              <SwitchRow
                id="pf-notify"
                label="Send the daily digest"
                help="Off: scans still run, but nothing is sent. Jobs found meanwhile go out once it's back on."
                checked={draft.notifyEnabled}
                onChange={(v) => setDraft((d) => ({ ...d, notifyEnabled: v }))}
              />
              <SwitchRow
                id="pf-empty"
                label="Notify when there's nothing new"
                help="Send “Nothing new today” instead of staying quiet."
                checked={draft.notifyWhenEmpty}
                onChange={(v) => setDraft((d) => ({ ...d, notifyWhenEmpty: v }))}
              />
            </fieldset>

            <FieldErrors id="pf-form-err" errors={[...(schemaErrors.form ?? []), ...(serverErrors.form ?? [])]} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!dirty || !parsed.success || save.isPending}>
                Save filters
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!dirty}
                onClick={() => {
                  setDraft(initial);
                  setServerErrors({});
                }}
              >
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <Card className="h-fit lg:sticky lg:top-4">
        <CardHeader>
          <CardTitle className="text-base">Try it</CardTitle>
          <CardDescription>Checks a title and location against the filters on the left, saved or not.</CardDescription>
        </CardHeader>
        <CardContent>
          <TryIt filters={filters} />
        </CardContent>
      </Card>
    </div>
  );
}
