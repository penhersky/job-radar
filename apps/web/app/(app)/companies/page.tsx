import type { Metadata } from "next";
import { Suspense } from "react";
import { AddCompanyDialog } from "@/components/companies/add-company-dialog";
import { CompaniesList } from "@/components/companies/companies-list";
import { PageHeader } from "@/components/page-header";
import { ListSkeleton } from "@/components/query-states";

export const metadata: Metadata = { title: "Companies" };

export default function CompaniesPage() {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Companies" description="The companies you follow, their sources and applications." />
        <AddCompanyDialog />
      </div>
      <Suspense fallback={<ListSkeleton rows={8} className="h-12" />}>
        <CompaniesList />
      </Suspense>
    </>
  );
}
