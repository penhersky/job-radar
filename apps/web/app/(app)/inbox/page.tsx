import type { Metadata } from "next";
import { Suspense } from "react";
import { InboxView } from "@/components/inbox/inbox-view";
import { PageHeader } from "@/components/page-header";
import { ListSkeleton } from "@/components/query-states";

export const metadata: Metadata = { title: "Inbox" };

export default function InboxPage() {
  return (
    <>
      <PageHeader title="Inbox" description="New, untriaged jobs, grouped by company." />
      <Suspense fallback={<ListSkeleton />}>
        <InboxView />
      </Suspense>
    </>
  );
}
