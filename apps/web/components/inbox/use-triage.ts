"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useApplicationDrawer } from "@/components/applications/application-drawer";
import { api } from "@/lib/api/client";

export type TriageAction = "apply" | "later" | "skip";

const LABEL: Record<TriageAction, string> = { apply: "Application draft created", later: "Saved for later", skip: "Skipped" };

/**
 * Inbox triage with an optimistic UI: the job disappears at once (kept in `hidden` until the server
 * confirms), with a 5 s Undo toast. A failure brings the job back with an error toast.
 * Apply opens the application drawer on the new draft (company, position, link and date prefilled).
 */
export function useInboxTriage() {
  const qc = useQueryClient();
  const { openApplication, closeApplication } = useApplicationDrawer();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const hide = useCallback((id: string) => setHidden((s) => new Set(s).add(id)), []);
  const show = useCallback(
    (id: string) =>
      setHidden((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      }),
    [],
  );
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: ["jobs"] }), [qc]);

  const triage = useCallback(
    async (job: { id: string; title: string }, action: TriageAction) => {
      hide(job.id);
      try {
        let undo: () => Promise<unknown>;
        if (action === "apply") {
          const { id: applicationId } = await api.applications.createFromJob(job.id);
          void qc.invalidateQueries({ queryKey: ["applications"] });
          openApplication(applicationId);
          undo = async () => {
            closeApplication(applicationId);
            await api.applications.undoFromJob(applicationId);
            void qc.invalidateQueries({ queryKey: ["applications"] });
          };
        } else {
          await api.jobs.update(job.id, { triage: action });
          undo = () => api.jobs.update(job.id, { triage: "new" });
        }
        refresh();
        toast.success(LABEL[action], {
          description: job.title,
          duration: 5000,
          action: {
            label: "Undo",
            onClick: () => {
              undo()
                .then(() => {
                  show(job.id);
                  refresh();
                })
                .catch((e: unknown) => toast.error(`Undo failed: ${(e as Error).message}`));
            },
          },
        });
      } catch (e) {
        show(job.id);
        toast.error(`Couldn't ${action === "apply" ? "apply" : `mark as ${action}`}: ${(e as Error).message}`);
      }
    },
    [hide, show, refresh, qc, openApplication, closeApplication],
  );

  return { hidden, triage };
}
