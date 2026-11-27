import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Inbox" };

export default function InboxPage() {
  return (
    <PlaceholderPage
      href="/inbox"
      description="New and untriaged jobs, grouped by company."
      milestone="M3"
    />
  );
}
