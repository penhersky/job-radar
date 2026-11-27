import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Jobs" };

export default function JobsPage() {
  return (
    <PlaceholderPage href="/jobs" description="Every stored job, open and closed." milestone="M3" />
  );
}
