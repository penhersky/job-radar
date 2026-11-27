"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { checkPasskey } from "@/lib/api/client";
import { clearPasskey, currentPasskey, PASSKEY_REJECTED_EVENT, setPasskey } from "@/lib/api/passkey";

type State = "checking" | "locked" | "unlocked" | "offline";

/**
 * Interim auth (until Supabase Auth in M3): asks once for the app passkey, verifies it with
 * /api/auth/check, stores it in localStorage and shows the app. If the server later rejects it,
 * the gate asks again.
 */
export function PasskeyGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const verifyStored = useCallback(async () => {
    setState("checking");
    const result = await checkPasskey(currentPasskey());
    if (result === "ok") setState("unlocked");
    else if (result === "rejected") {
      clearPasskey();
      setState("locked");
    } else setState("offline");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time check against the server on mount
    void verifyStored();
    const onRejected = () => {
      clearPasskey();
      setError("Your passkey was not accepted. Enter it again.");
      setState("locked");
    };
    window.addEventListener(PASSKEY_REJECTED_EVENT, onRejected);
    return () => window.removeEventListener(PASSKEY_REJECTED_EVENT, onRejected);
  }, [verifyStored]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const key = value.trim();
    if (!key) return;
    setSubmitting(true);
    setError(null);
    const result = await checkPasskey(key);
    setSubmitting(false);
    if (result === "ok") {
      setPasskey(key);
      setValue("");
      setState("unlocked");
    } else if (result === "rejected") {
      setError("Wrong passkey.");
    } else {
      setError("Couldn't reach the server. Try again.");
    }
  }

  if (state === "unlocked") return <>{children}</>;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <Radar aria-hidden className="mx-auto size-8" />
          <CardTitle>Job Radar</CardTitle>
          <CardDescription>
            {state === "checking" ? "Checking access…" : state === "offline" ? "The server didn't answer." : "Enter your passkey to continue."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {state === "checking" ? (
            <div className="flex justify-center py-2" aria-busy="true">
              <Loader2 aria-hidden className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : state === "offline" ? (
            <Button className="w-full" variant="outline" onClick={() => void verifyStored()}>
              Try again
            </Button>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <label htmlFor="passkey" className="sr-only">
                Passkey
              </label>
              <Input
                id="passkey"
                type="password"
                autoComplete="current-password"
                autoFocus
                placeholder="Passkey"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "passkey-error" : undefined}
              />
              {error ? (
                <p id="passkey-error" role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={submitting || !value.trim()}>
                {submitting ? <Loader2 aria-hidden className="animate-spin" /> : <KeyRound aria-hidden />}
                Unlock
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}

/** Forget the stored passkey on this device. */
export function LockButton() {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        clearPasskey();
        window.location.reload();
      }}
      title="Forget the passkey on this device"
    >
      <KeyRound aria-hidden />
      <span className="sr-only sm:not-sr-only">Lock</span>
    </Button>
  );
}
