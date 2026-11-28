import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { RunsList } from "@/components/runs/runs-views";

export const metadata: Metadata = { title: "Runs" };

export default function RunsPage() {
  return (
    <>
      <PageHeader title="Runs" description="Every scan: cron, UI and manual." />
      <RunsList />
    </>
  );
}
