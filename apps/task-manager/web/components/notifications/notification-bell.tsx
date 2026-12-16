"use client";

import type { ApiNotificationResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { Bell, LoaderCircle } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FocusEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { spring } from "@/lib/motion";
import { announceTaskChanged } from "@/lib/session/task-events";
import { NotificationItem } from "./notification-item";
import { useNotifications } from "./use-notifications";

/** Under the header and as wide as the screen on phones; hung from the bell above that. */
const UNDER_BELL =
  "fixed inset-x-4 top-18 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96";

export function NotificationBell() {
  const router = useRouter();
  const inbox = useNotifications();
  const { items, unreadCount, arrival, readFailure } = inbox;
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();

    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    // On the document: a retry button that has gone leaves focus on the body.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  /** Tabbing on past the panel closes it. */
  function onBlur(event: FocusEvent) {
    if (event.relatedTarget && !root.current?.contains(event.relatedTarget)) setOpen(false);
  }

  function openItem(item: ApiNotificationResponse) {
    setOpen(false);
    button.current?.focus();
    inbox.markRead(item);
    const { teamId, taskId } = item.payload;
    const path = `/teams/${encodeURIComponent(teamId)}`;
    const query = `?task=${encodeURIComponent(taskId)}`;
    // Already there: the URL won't change, so the board has to be told.
    if (window.location.pathname === path && window.location.search === query) {
      announceTaskChanged(taskId);
    }
    router.push(path + query);
  }

  const failure = readFailure && (
    <Alert
      className="shadow-float"
      action={
        <Button
          variant="quiet"
          onClick={() => {
            button.current?.focus();
            inbox.dismissReadFailure();
          }}
        >
          Dismiss
        </Button>
      }
    >
      {readFailure}
    </Alert>
  );

  return (
    <div ref={root} className="relative" onBlur={onBlur}>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        onClick={() => setOpen(!open)}
        className="relative flex size-11 items-center justify-center rounded-control transition-colors duration-150 hover:bg-fog-deep"
      >
        {/* Remounted by an arrival, and only then, to ring once. */}
        <motion.span
          key={arrival.seq}
          aria-hidden="true"
          initial={arrival.seq > 0 ? { rotate: -22 } : false}
          animate={{ rotate: 0 }}
          transition={spring.settle}
          className="flex origin-top"
        >
          <Bell className="size-5" />
        </motion.span>
        <motion.span
          key={`count-${arrival.seq}`}
          aria-hidden="true"
          initial={arrival.seq > 0 ? { scale: 1.7 } : false}
          animate={{ scale: 1 }}
          transition={spring.settle}
          className={clsx(
            "absolute top-1 right-0.5 h-5 min-w-5 items-center justify-center rounded-full bg-marigold px-1 font-display text-meta font-semibold text-ink",
            unreadCount > 0 ? "flex" : "hidden",
          )}
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </motion.span>
      </button>

      {/* No role="status": it is silent until something arrives. */}
      <p aria-live="polite" className="sr-only">
        <span key={arrival.seq}>{arrival.text}</span>
      </p>

      {/* Above the task sheet, which opening a notification brings up. */}
      {!open && failure && <div className={clsx(UNDER_BELL, "z-50")}>{failure}</div>}

      {open && (
        <div
          ref={panel}
          id={id}
          role="dialog"
          aria-labelledby={`${id}-title`}
          tabIndex={-1}
          className={clsx(
            UNDER_BELL,
            "menu-panel z-30 max-h-[min(70dvh,32rem)] overflow-y-auto rounded-menu border border-line bg-paper p-1.5 shadow-float",
          )}
        >
          <h2 id={`${id}-title`} className="px-2.5 pt-2 pb-2 font-display text-ticket">
            Notifications
          </h2>
          {failure && <div className="mb-1.5">{failure}</div>}
          {inbox.loadFailed ? (
            <Alert
              action={
                <Button
                  variant="quiet"
                  onClick={() => {
                    // This button is about to go.
                    panel.current?.focus();
                    inbox.retry();
                  }}
                >
                  Try again
                </Button>
              }
            >
              We couldn&apos;t load your notifications.
            </Alert>
          ) : !items ? (
            <p role="status" className="flex items-center gap-2.5 px-2.5 py-3 text-graphite">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              Loading notifications
            </p>
          ) : items.length === 0 ? (
            <p className="px-2.5 pt-1 pb-3 text-ui font-normal text-graphite">
              No notifications yet. When someone assigns you a task, it shows up here.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {items.map((item) => (
                <NotificationItem
                  key={item.id}
                  item={item}
                  unread={inbox.isUnread(item)}
                  onOpen={openItem}
                />
              ))}
            </ul>
          )}
          {items && unreadCount > items.filter(inbox.isUnread).length && (
            <p className="px-2.5 pt-2 pb-1 text-meta text-graphite">
              Showing your latest notifications
            </p>
          )}
        </div>
      )}
    </div>
  );
}
