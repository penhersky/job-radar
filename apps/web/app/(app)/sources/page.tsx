import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Sources" };

export default function SourcesPage() {
  return (
    <PlaceholderPage
      href="/sources"
      description="Source health, detection and config import."
      milestone="M3"
    />
  );
}
