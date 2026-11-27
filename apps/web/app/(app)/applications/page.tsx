import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Applications" };

export default function ApplicationsPage() {
  return (
    <PlaceholderPage href="/applications" description="Your application pipeline." milestone="M5" />
  );
}
