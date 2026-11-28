import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { SourcesBoard } from "@/components/sources/sources-board";

export const metadata: Metadata = { title: "Sources" };

export default function SourcesPage() {
  return (
    <>
      <PageHeader title="Sources" description="Career pages and boards by health: broken and suspect first." />
      <SourcesBoard />
    </>
  );
}
