"use client";

import type { ApiTaskResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { LoaderCircle, X } from "lucide-react";
import { motion, useIsPresent, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { loadTask } from "@/lib/api/tasks";
import { useResource } from "@/lib/hooks/use-resource";
import { duration } from "@/lib/motion";

const FOCUSABLE = "button, input, select, textarea, a[href]";
/** Tailwind's max-w-md, the sheet's width on wider screens. */
const SHEET_WIDTH = 448;

/** Where the panel starts from and returns to: over the ticket it came from. */
function atTicket(from: DOMRect | undefined) {
  if (!from) return { opacity: 0, x: 40, y: 0, scale: 0.98 };
  const width = Math.min(window.innerWidth, SHEET_WIDTH);
  return {
    opacity: 0,
    x: from.left - (window.innerWidth - width),
    y: from.top,
    scale: Math.min(Math.max(from.width / width, 0.3), 0.9),
  };
}

interface TaskSheetProps {
  taskId: string;
  label: string;
  /** The ticket it was opened from, so it grows out of it. */
  from?: DOMRect;
  onClose: () => void;
  children: ReactNode;
}

/** A modal panel: focus goes in, stays in, and returns to the ticket. */
export function TaskSheet({ taskId, label, from, onClose, children }: TaskSheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  /** False while animating out: no longer a thing to interact with. */
  const present = useIsPresent();
  const still = useReducedMotion();
  const away = still ? { opacity: 0 } : atTicket(from);

  useEffect(() => {
    if (!present) return;
    panel.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [present]);

  // Focus goes back as closing starts, not when the animation ends.
  useEffect(() => {
    // Unless another sheet has already taken over.
    if (present || document.querySelectorAll('[role="dialog"]').length > 1) return;
    // Compared, not put in a selector: the id comes from the URL.
    const card = [...document.querySelectorAll<HTMLElement>("[data-card]")].find(
      (element) => element.dataset.card === taskId,
    );
    const opener = card?.querySelector<HTMLElement>("[data-opener]");
    (opener ?? document.getElementById("board-title"))?.focus();
  }, [present, taskId]);

  useEffect(() => {
    if (!present) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Something inside, such as the assignee picker, has already used it.
        if (event.defaultPrevented) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (stop) => !stop.matches(":disabled"),
      );
      const first = stops[0];
      const last = stops.at(-1);
      const at = document.activeElement;
      const outside = at === panel.current || !panel.current.contains(at);
      if (outside || at === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, present]);

  const ease = [0.2, 0.8, 0.2, 1] as const;

  return (
    <div className={clsx("fixed inset-0 z-40", !present && "pointer-events-none")}>
      <motion.div
        aria-hidden="true"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: duration.quick }}
        className="absolute inset-0 bg-ink/30"
      />
      <motion.div
        ref={panel}
        // So layout animations inside allow for the panel's scrolling.
        layoutScroll
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        initial={away}
        animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
        exit={{ ...away, transition: { duration: duration.quick, ease } }}
        transition={{ duration: duration.base, ease }}
        style={{ originX: 0, originY: 0 }}
        className="absolute inset-y-0 right-0 w-full overflow-y-auto bg-paper px-5 pt-3 pb-8 shadow-float sm:max-w-md sm:rounded-l-sheet sm:px-7"
      >
        <div className="mb-3 flex justify-end">
          <Button variant="quiet" onClick={onClose}>
            <X aria-hidden="true" className="size-4" />
            Close
          </Button>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

interface MissingTaskProps {
  taskId: string;
  teamId: string;
  onFound: (task: ApiTaskResponse) => void;
}

export function TaskNotFound() {
  const heading = useRef<HTMLHeadingElement>(null);

  // It can replace an editor that had the focus, which would then be lost.
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);

  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="font-display text-sheet">
        Task not found
      </h2>
      <p className="mt-2 text-graphite">
        It may have been deleted, or it belongs to another team. Close this to see the board.
      </p>
    </>
  );
}

/** A link to a task the board doesn't have yet: fetch it, or say it isn't here. */
export function MissingTask({ taskId, teamId, onFound }: MissingTaskProps) {
  const load = useCallback(() => loadTask(taskId), [taskId]);
  const found = useResource(load);
  const task = found.status === "ready" ? found.data : undefined;
  const ours = task?.teamId === teamId;

  useEffect(() => {
    if (task && ours) onFound(task);
  }, [task, ours, onFound]);

  const notFound =
    (task && !ours) ||
    (found.status === "error" &&
      found.error instanceof ApiError &&
      (found.error.status === 404 || found.error.status === 400));

  if (notFound) return <TaskNotFound />;
  if (found.status === "error") {
    return (
      <Alert
        action={
          <Button variant="quiet" onClick={found.reload}>
            Try again
          </Button>
        }
      >
        We couldn&apos;t load this task. {describeError(found.error)}
      </Alert>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2.5 text-graphite">
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      Loading the task
    </p>
  );
}
