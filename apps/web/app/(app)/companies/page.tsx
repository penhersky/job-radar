import type { Metadata } from "next";
import { PlaceholderPage } from "@/components/placeholder-page";

export const metadata: Metadata = { title: "Companies" };

export default function CompaniesPage() {
  return (
    <PlaceholderPage
      href="/companies"
      description="Companies you follow and their career pages."
      milestone="M3"
    />
  );
}
