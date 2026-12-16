"use client";

import type { ApiNotificationResponse } from "@task-manager/shared/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { describeError } from "@/lib/api/describe-error";
import { loadNotifications, markNotificationRead } from "@/lib/api/notifications";
import { announceTaskChanged } from "@/lib/session/task-events";

const POLL_MS = 15_000;

type List = Awaited<ReturnType<typeof loadNotifications>>;

/** `seq` changes with every new arrival, even if the words don't. */
interface Arrival {
  seq: number;
  text: string;
}

function describeArrival(fresh: ApiNotificationResponse[]): string {
  const [first] = fresh;
  if (fresh.length > 1 || !first) return `${fresh.length} new notifications`;
  const { assignedByName, taskTitle } = first.payload;
  return `New notification: ${assignedByName} assigned you ${taskTitle}`;
}

/**
 * The signed-in user's notifications, polled while the tab is visible. What the
 * user has read here is kept apart from what the server last said, so a list
 * answered late can't turn an item unread again, and a failed request is undone
 * by forgetting it.
 */
export function useNotifications() {
  const [list, setList] = useState<List>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [arrival, setArrival] = useState<Arrival>({ seq: 0, text: "" });
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set<string>());
  const [readFailure, setReadFailure] = useState<string>();
  /** The same set, readable before the next render, so one item is posted once. */
  const marked = useRef(new Set<string>());
  /** Every id seen so far. Unset until the first list, which announces nothing. */
  const known = useRef<Set<string>>(undefined);
  const pollNow = useRef<() => void>(() => {});

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function accept(next: List) {
      const seen = known.current;
      const fresh = seen ? next.items.filter((item) => !item.readAt && !seen.has(item.id)) : [];
      known.current = new Set([...(seen ?? []), ...next.items.map((item) => item.id)]);
      setList(next);
      setLoadFailed(false);
      for (const item of fresh) announceTaskChanged(item.payload.taskId);
      if (fresh.length > 0) {
        setArrival(({ seq }) => ({ seq: seq + 1, text: describeArrival(fresh) }));
      }
    }

    async function poll() {
      if (stopped || inFlight) return;
      inFlight = true;
      clearTimeout(timer);
      try {
        const next = await loadNotifications();
        if (!stopped) accept(next);
      } catch {
        // Quiet: it only shows if there is nothing to show instead. A 401 is
        // announced by the API client, and the shell goes to login.
        if (!stopped) setLoadFailed(true);
      } finally {
        inFlight = false;
        // Counted from the answer, so requests never pile up.
        clearTimeout(timer);
        if (!stopped && document.visibilityState === "visible") {
          timer = setTimeout(() => void poll(), POLL_MS);
        }
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") void poll();
      else clearTimeout(timer);
    }

    pollNow.current = () => void poll();
    document.addEventListener("visibilitychange", onVisibilityChange);
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const retry = useCallback(() => {
    setLoadFailed(false);
    pollNow.current();
  }, []);

  const markRead = useCallback((item: ApiNotificationResponse) => {
    if (item.readAt || marked.current.has(item.id)) return;
    marked.current.add(item.id);
    setReadHere(new Set(marked.current));
    setReadFailure(undefined);
    markNotificationRead(item.id).catch((error: unknown) => {
      marked.current.delete(item.id);
      setReadHere(new Set(marked.current));
      setReadFailure(`Couldn't mark “${item.payload.taskTitle}” as read. ${describeError(error)}`);
    });
  }, []);

  const isUnread = (item: ApiNotificationResponse) => !item.readAt && !readHere.has(item.id);
  // The server's total includes items past the list's limit, so take away only
  // those it still counts as unread and we don't.
  const readSince = list?.items.filter((item) => !item.readAt && readHere.has(item.id)).length ?? 0;

  return {
    items: list?.items,
    unreadCount: Math.max(0, (list?.unreadCount ?? 0) - readSince),
    isUnread,
    loadFailed: loadFailed && !list,
    retry,
    arrival,
    markRead,
    readFailure,
    dismissReadFailure: useCallback(() => setReadFailure(undefined), []),
  };
}
