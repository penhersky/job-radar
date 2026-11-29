"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { toast } from "sonner";
import { ErrorState, ListSkeleton } from "@/components/query-states";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ApplicationPatch, ManualApplication } from "@/lib/api/contracts";
import { formatDate, kyivToday } from "@/lib/format";
import { useApplication, useCreateApplication, useUpdateApplication } from "@/lib/query/hooks";
import { ApplicationForm, emptyValues, valuesFromRow, type ApplicationPrefill } from "./application-form";

type DrawerState = { mode: "edit"; id: string } | { mode: "new"; prefill?: ApplicationPrefill } | null;

interface DrawerApi {
  /** Open the editor for an existing application. */
  openApplication: (id: string) => void;
  /** Open an empty editor ("Add application"), optionally prefilled. */
  newApplication: (prefill?: ApplicationPrefill) => void;
  /** Close the drawer; with an id, only if it shows that application (e.g. after Undo Apply). */
  closeApplication: (id?: string) => void;
}

const DrawerContext = createContext<DrawerApi | null>(null);

export function useApplicationDrawer(): DrawerApi {
  const ctx = useContext(DrawerContext);
  if (!ctx) throw new Error("useApplicationDrawer needs <ApplicationDrawerProvider>");
  return ctx;
}

/** One application drawer for the whole app (Applications, Inbox Apply, Jobs sheet, Company page). */
export function ApplicationDrawerProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DrawerState>(null);
  const openApplication = useCallback((id: string) => setState({ mode: "edit", id }), []);
  const newApplication = useCallback((prefill?: ApplicationPrefill) => setState({ mode: "new", prefill }), []);
  const closeApplication = useCallback((id?: string) => setState((s) => (!id || (s?.mode === "edit" && s.id === id) ? null : s)), []);
  const value = useMemo(() => ({ openApplication, newApplication, closeApplication }), [openApplication, newApplication, closeApplication]);
  return (
    <DrawerContext.Provider value={value}>
      {children}
      <Sheet open={!!state} onOpenChange={(o) => !o && setState(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {state?.mode === "edit" && <EditBody key={state.id} id={state.id} onClose={() => setState(null)} />}
          {state?.mode === "new" && <NewBody prefill={state.prefill} onClose={() => setState(null)} />}
        </SheetContent>
      </Sheet>
    </DrawerContext.Provider>
  );
}

function EditBody({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useApplication(id);
  const update = useUpdateApplication();
  const a = q.data;
  return (
    <>
      <SheetHeader>
        <SheetTitle>{a?.position ?? "Application"}</SheetTitle>
        <SheetDescription>{a ? `${a.companyName} · applied ${formatDate(a.appliedOn)}` : "Loading…"}</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-6">
        {q.isPending ? (
          <ListSkeleton rows={6} className="h-9" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <ApplicationForm
            key={a!.updatedAt}
            mode="edit"
            initial={valuesFromRow(a!)}
            extra={a!.extra}
            pending={update.isPending}
            onCancel={onClose}
            onSubmit={(patch) => {
              // Optimistic: the lists update at once; a failure rolls back with a toast.
              update.mutate({ id, patch: patch as ApplicationPatch }, { onSuccess: () => toast.success("Application saved") });
              onClose();
            }}
          />
        )}
      </div>
    </>
  );
}

function NewBody({ prefill, onClose }: { prefill?: ApplicationPrefill; onClose: () => void }) {
  const create = useCreateApplication();
  const [initial] = useState(() => emptyValues(kyivToday(new Date()), prefill));
  return (
    <>
      <SheetHeader>
        <SheetTitle>Add application</SheetTitle>
        <SheetDescription>For a job found elsewhere: LinkedIn, e-mail, a job board.</SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-6">
        <ApplicationForm
          mode="new"
          initial={initial}
          pending={create.isPending}
          onCancel={onClose}
          onSubmit={(body) =>
            create.mutate(body as ManualApplication, {
              onSuccess: () => {
                toast.success("Application added");
                onClose();
              },
            })
          }
        />
      </div>
    </>
  );
}
