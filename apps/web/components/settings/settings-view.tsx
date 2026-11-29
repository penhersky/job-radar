"use client";

import { useState } from "react";
import { Download, Send, Settings } from "lucide-react";
import { toast } from "sonner";
import type { Profile } from "@job-radar/config";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import { useSaveSetting, useSettings } from "@/lib/query/hooks";
import { ProfileEditor } from "./profile-editor";

function CandidateCard({ markdown }: { markdown: string }) {
  const [value, setValue] = useState(markdown);
  const save = useSaveSetting();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Candidate profile</CardTitle>
        <CardDescription>Markdown about you, used for LLM scoring (M6).</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              { key: "candidate", value: { markdown: value } },
              { onSuccess: () => toast.success("Candidate profile saved"), onError: (err) => toast.error(`Couldn't save: ${err.message}`) },
            );
          }}
        >
          <Label htmlFor="candidate-md" className="sr-only">
            Candidate profile (markdown)
          </Label>
          <Textarea id="candidate-md" rows={14} spellCheck={false} className="font-mono text-sm" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button type="submit" className="justify-self-start" disabled={value === markdown || save.isPending}>
            Save profile
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function TelegramCard() {
  const [pending, setPending] = useState(false);
  async function send() {
    setPending(true);
    try {
      await api.settings.telegramTest();
      toast.success("Test message sent", { description: "Check Telegram." });
    } catch (e) {
      toast.error(`Test message failed: ${(e as Error).message}`);
    } finally {
      setPending(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Telegram</CardTitle>
        <CardDescription>Checks the bot token and chat id the web app has.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" disabled={pending} onClick={() => void send()}>
          <Send aria-hidden /> {pending ? "Sending…" : "Send test message"}
        </Button>
      </CardContent>
    </Card>
  );
}

function DataCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Data</CardTitle>
        <CardDescription>UTF-8 CSV with quoted fields; opens in Google Sheets (File → Import) and Excel.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <a href="/api/export/jobs" download>
            <Download aria-hidden /> Export jobs CSV
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href="/api/export/applications" download>
            <Download aria-hidden /> Export applications CSV
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}

export function SettingsView() {
  const q = useSettings();
  if (q.isPending) return <ListSkeleton rows={4} className="h-40" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { profile, candidate, updatedAt } = q.data;
  return (
    <div className="grid gap-6">
      {profile ? (
        <ProfileEditor key={updatedAt.profile} profile={profile as Profile} />
      ) : (
        <EmptyState icon={Settings} title="No filters saved yet">
          <p>
            Run <code>pnpm db:seed</code> to load the defaults from <code>config/profile.example.yaml</code>.
          </p>
        </EmptyState>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <CandidateCard key={updatedAt.candidate ?? "none"} markdown={candidate?.markdown ?? ""} />
        <div className="grid content-start gap-6">
          <TelegramCard />
          <DataCard />
        </div>
      </div>
    </div>
  );
}
