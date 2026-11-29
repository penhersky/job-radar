"use client";

import { useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { BellRing, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { APP_STATUS_CLOSED, APP_STATUS_LABEL, APP_STATUS_ORDER, type AppStatus } from "@/lib/app-status";
import { groupByStatus, type ApplicationItem } from "@/lib/applications";
import { formatDate } from "@/lib/format";
import { useUpdateApplication } from "@/lib/query/hooks";
import { cn } from "@/lib/utils";
import { useApplicationDrawer } from "./application-drawer";

function CardBody({ a }: { a: ApplicationItem }) {
  return (
    <>
      <span className="block text-sm font-medium">{a.companyName}</span>
      <span className="block text-sm text-muted-foreground">{a.position}</span>
      <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        {formatDate(a.appliedOn)}
        {a.needFollowUp && (
          <span className="inline-flex items-center gap-1 text-amber-600">
            <BellRing aria-hidden className="size-3" /> follow up
          </span>
        )}
      </span>
    </>
  );
}

function BoardCard({ a, onMove }: { a: ApplicationItem; onMove: (a: ApplicationItem, s: AppStatus) => void }) {
  const { openApplication } = useApplicationDrawer();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: a.id, data: { application: a } });
  return (
    <li ref={setNodeRef} className={cn("relative rounded-lg border bg-card shadow-xs", isDragging && "opacity-40")}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-roledescription="Draggable application"
        onClick={() => openApplication(a.id)}
        className="w-full cursor-grab touch-manipulation p-3 pr-9 text-left active:cursor-grabbing"
      >
        <CardBody a={a} />
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="absolute top-1.5 right-1.5 size-7" aria-label={`Move ${a.companyName} – ${a.position}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          {APP_STATUS_ORDER.filter((s) => s !== a.status).map((s) => (
            <DropdownMenuItem key={s} onSelect={() => onMove(a, s)}>
              {APP_STATUS_LABEL[s]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function Column({ status, items, onMove }: { status: AppStatus; items: ApplicationItem[]; onMove: (a: ApplicationItem, s: AppStatus) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={`${APP_STATUS_LABEL[status]}: ${items.length}`}
      className={cn("flex w-64 shrink-0 snap-start flex-col rounded-lg bg-muted/50 p-2", isOver && "ring-2 ring-primary", APP_STATUS_CLOSED.has(status) && "bg-muted/25")}
    >
      <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-medium">
        {APP_STATUS_LABEL[status]}
        <span className="text-xs text-muted-foreground">{items.length}</span>
      </h2>
      <ul className="grid min-h-16 content-start gap-2">
        {items.map((a) => (
          <BoardCard key={a.id} a={a} onMove={onMove} />
        ))}
      </ul>
    </section>
  );
}

/**
 * Kanban by status. Dragging a card to another column (mouse, or touch after a short press) saves
 * the new status optimistically. Each card's "Move to" menu does the same without dragging, which
 * is the keyboard path: Enter on a card opens the drawer instead of starting a drag.
 */
export function ApplicationsBoard({ items, statuses }: { items: readonly ApplicationItem[]; statuses?: readonly AppStatus[] }) {
  const update = useUpdateApplication();
  const [active, setActive] = useState<ApplicationItem | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );
  const groups = groupByStatus(items);
  const columns = statuses?.length ? APP_STATUS_ORDER.filter((s) => statuses.includes(s)) : APP_STATUS_ORDER;

  const move = (a: ApplicationItem, status: AppStatus) => {
    if (a.status === status) return;
    update.mutate({ id: a.id, patch: { status } }, { onSuccess: () => toast.success(`${a.companyName} → ${APP_STATUS_LABEL[status]}`) });
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActive(null);
    const a = e.active.data.current?.application as ApplicationItem | undefined;
    if (a && e.over) move(a, e.over.id as AppStatus);
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => setActive((e.active.data.current?.application as ApplicationItem | undefined) ?? null)}
      onDragCancel={() => setActive(null)}
      onDragEnd={onDragEnd}
    >
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
        {columns.map((s) => (
          <Column key={s} status={s} items={groups[s]} onMove={move} />
        ))}
      </div>
      <DragOverlay>{active ? <div className="w-60 rounded-lg border bg-card p-3 shadow-lg"><CardBody a={active} /></div> : null}</DragOverlay>
    </DndContext>
  );
}
