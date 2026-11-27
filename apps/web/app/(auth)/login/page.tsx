import type { Metadata } from "next";
import { Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Sign in" };

// Google sign-in via Supabase Auth arrives in M3.
export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <Radar aria-hidden className="mx-auto size-8" />
          <CardTitle>Job Radar</CardTitle>
          <CardDescription>Sign in with your allowed Google account.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button className="w-full" disabled title="Available in M3">
            Continue with Google
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
