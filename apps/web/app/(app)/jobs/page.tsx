import type { Metadata } from "next";
import { Suspense } from "react";
import { JobsTable } from "@/components/jobs/jobs-table";
import { PageHeader } from "@/components/page-header";
import { ListSkeleton } from "@/components/query-states";

export const metadata: Metadata = { title: "Jobs" };

export default function JobsPage() {
  return (
    <>
      <PageHeader title="Jobs" description="Every stored job: filter, sort, triage in bulk, add notes." />
      <Suspense fallback={<ListSkeleton rows={8} className="h-10" />}>
        <JobsTable />
      </Suspense>
    </>
  );
}
