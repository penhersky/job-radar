"use client";

import { KanbanSquare, Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApplications } from "@/lib/query/hooks";
import { useApplicationDrawer } from "./application-drawer";
import { ApplicationFilters, useApplicationFilters } from "./application-filters";
import { ApplicationsBoard } from "./applications-board";
import { ApplicationsTable } from "./applications-table";

/** /applications: Table and Board over the same filters (all in the URL). */
export function ApplicationsView() {
  const { get, set, query, status } = useApplicationFilters();
  const { newApplication } = useApplicationDrawer();
  const apps = useApplications(query);
  const view = get("view") === "board" ? "board" : "table";
  const filtered = Object.values(query).some((v) => v !== undefined);

  const body = (content: (items: NonNullable<typeof apps.data>["items"]) => React.ReactNode) =>
    apps.isPending ? (
      <ListSkeleton rows={8} className="h-10" />
    ) : apps.isError ? (
      <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />
    ) : apps.data.items.length === 0 ? (
      <EmptyState icon={KanbanSquare} title={filtered ? "No applications match these filters" : "No applications yet"}>
        {!filtered && (
          <Button onClick={() => newApplication()}>
            <Plus aria-hidden /> Add application
          </Button>
        )}
      </EmptyState>
    ) : (
      content(apps.data.items)
    );

  return (
    <Tabs value={view} onValueChange={(v) => set({ view: v === "board" ? "board" : null })}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="table">Table</TabsTrigger>
          <TabsTrigger value="board">Board</TabsTrigger>
        </TabsList>
        <Button onClick={() => newApplication()}>
          <Plus aria-hidden /> Add application
        </Button>
      </div>
      <ApplicationFilters />
      <TabsContent value="table">{body((items) => <ApplicationsTable items={items} />)}</TabsContent>
      <TabsContent value="board">{body((items) => <ApplicationsBoard items={items} statuses={status} />)}</TabsContent>
    </Tabs>
  );
}
