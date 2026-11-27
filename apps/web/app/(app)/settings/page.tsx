import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <PlaceholderPage
      href="/settings"
      description="Filters, candidate profile, Telegram and exports."
      milestone="M5"
    />
  );
}
