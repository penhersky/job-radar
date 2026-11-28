import type { Metadata } from "next";
import { Radar } from "lucide-react";
import { GoogleSignIn } from "@/components/google-sign-in";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  "not-allowed": "This Google account isn't allowed to use Job Radar. You've been signed out.",
  "auth-failed": "Sign-in didn't complete. Please try again.",
  "auth-config": "Sign-in isn't configured on this server: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then redeploy (see docs/ops.md).",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error ? ERRORS[error] : undefined;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <Radar aria-hidden className="mx-auto size-8" />
          <CardTitle>
            <h1>Job Radar</h1>
          </CardTitle>
          <CardDescription>Sign in with your allowed Google account.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {message && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {message}
            </p>
          )}
          <GoogleSignIn />
        </CardContent>
      </Card>
    </main>
  );
}
