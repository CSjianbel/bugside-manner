"use client";

import type { TaskStatus } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { useId, useState, type ReactNode } from "react";
import { STATUS_LABEL } from "./status";

interface BoardColumnProps {
  status: TaskStatus;
  count: number;
  emptyText: string;
  /** Sits above the tickets: the new-task form. */
  header?: ReactNode;
  onDropTask: (taskId: string, status: TaskStatus) => void;
  children: ReactNode;
}

/** A tray that tickets lie in, and can be dropped into. */
export function BoardColumn({
  status,
  count,
  emptyText,
  header,
  onDropTask,
  children,
}: BoardColumnProps) {
  const headingId = useId();
  const [over, setOver] = useState(false);

  return (
    <section
      aria-labelledby={headingId}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        onDropTask(event.dataTransfer.getData("text/plain"), status);
      }}
      className={clsx(
        "flex min-w-0 flex-col gap-3 rounded-sheet bg-fog-deep p-3 outline-2 -outline-offset-2 outline-dashed",
        over ? "outline-ink" : "outline-transparent",
      )}
    >
      <h2 className="flex items-baseline gap-2 px-2 pt-1 font-display text-ticket">
        <span id={headingId}>{STATUS_LABEL[status]}</span>
        <span className="text-meta font-medium text-graphite">{count}</span>
      </h2>
      {header}
      <ul className="flex flex-col gap-3">{children}</ul>
      {count === 0 && <p className="px-2 pb-2 text-meta text-graphite">{emptyText}</p>}
    </section>
  );
}
