"use client";

import type {
  ApiTaskResponse,
  ApiTeamMemberResponse,
  TaskStatus,
} from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Menu } from "@/components/ui/menu";
import { DATE_LOCALE } from "@/lib/date-locale";
import { spring } from "@/lib/motion";
import { Assignee, type Arrival } from "./assignee";
import { STATUS_LABEL, STATUSES } from "./status";

const shortDate = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export interface TicketActions {
  onOpen: (taskId: string, from: DOMRect) => void;
  onMove: (task: ApiTaskResponse, status: TaskStatus) => void;
}

interface TaskTicketProps extends TicketActions {
  task: ApiTaskResponse;
  members: ApiTeamMemberResponse[];
  meId: string;
  /** Set when someone has just been given this task and the sheet is out of the way. */
  arrival?: Arrival;
}

export function TaskTicket({ task, members, meId, arrival, onOpen, onMove }: TaskTicketProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const done = task.status === "DONE";
  const due = task.dueDate && shortDate.format(new Date(`${task.dueDate}T00:00:00Z`));
  // en-CA writes dates as YYYY-MM-DD, here in the reader's own time zone.
  const overdue = !done && !!task.dueDate && task.dueDate < new Date().toLocaleDateString("en-CA");

  return (
    <motion.li
      layout="position"
      layoutId={task.id}
      transition={spring.layout}
      data-card={task.id}
      // Above its neighbours while the menu hangs over them.
      className={clsx("relative", menuOpen && "z-10")}
    >
      <div
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", task.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        className="ticket cursor-grab active:cursor-grabbing"
      >
        <div className="ticket-body px-4 pt-3.5 pb-4">
          <h3 className="font-display text-ticket break-words">
            <button
              type="button"
              data-opener
              onClick={(event) => {
                const ticket = event.currentTarget.closest(".ticket")!;
                onOpen(task.id, ticket.getBoundingClientRect());
              }}
              className={clsx(
                // The hit area covers the whole ticket body; the stub keeps its own controls.
                "rounded-chip text-left font-[inherit] decoration-2 underline-offset-4 after:absolute after:inset-0 hover:underline",
                done && "text-graphite",
              )}
            >
              {task.title}
            </button>
          </h3>
          {(task.dueDate || done) && (
            <p
              className={clsx(
                "mt-1.5 flex items-center gap-1.5 text-meta",
                overdue ? "font-medium text-brick" : "text-graphite",
              )}
            >
              {done && <Check aria-hidden="true" className="size-3.5 text-pine" />}
              {due ? `${overdue ? "Overdue," : "Due"} ${due}` : "Done"}
            </p>
          )}
        </div>
        <div className="ticket-stub flex items-center justify-between gap-2 py-1 pr-2 pl-4">
          <Assignee
            assigneeId={task.assigneeId}
            members={members}
            meId={meId}
            needsMe={task.assigneeId === meId && !done}
            arrival={arrival}
          />
          <Menu
            label={`Move ${task.title}`}
            panelWidth="w-48"
            open={menuOpen}
            onOpenChange={setMenuOpen}
            trigger={
              <span className="flex items-center gap-1 px-1 font-display text-ui font-semibold">
                Move
                <ChevronDown aria-hidden="true" className="size-4" />
              </span>
            }
            items={STATUSES.filter((status) => status !== task.status).map((status) => ({
              label: `Move to ${STATUS_LABEL[status]}`,
              onSelect: () => {
                setMenuOpen(false);
                onMove(task, status);
              },
            }))}
          />
        </div>
      </div>
    </motion.li>
  );
}
