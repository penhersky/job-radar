import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Runs" };

export default function RunsPage() {
  return (
    <PlaceholderPage
      href="/runs"
      description="Scan history and per-source results."
      milestone="M3"
    />
  );
}
