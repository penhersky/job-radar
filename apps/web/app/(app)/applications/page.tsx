import type { Metadata } from "next";
import { Suspense } from "react";
import { ApplicationsView } from "@/components/applications/applications-view";
import { PageHeader } from "@/components/page-header";
import { ListSkeleton } from "@/components/query-states";

export const metadata: Metadata = { title: "Applications" };

export default function ApplicationsPage() {
  return (
    <>
      <PageHeader title="Applications" description="Your pipeline: every application, as a table or a board." />
      <Suspense fallback={<ListSkeleton rows={8} className="h-10" />}>
        <ApplicationsView />
      </Suspense>
    </>
  );
}
