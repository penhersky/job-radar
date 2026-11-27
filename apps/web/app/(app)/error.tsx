"use client";

import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <EmptyState icon={TriangleAlert} title="Something went wrong">
      <p className="mb-4">{error.message || "An unexpected error occurred."}</p>
      {error.digest ? <p className="mb-4 font-mono text-xs">ref {error.digest}</p> : null}
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </EmptyState>
  );
}
