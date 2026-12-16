"use client";

import { useCallback, useRef, useState } from "react";

/**
 * The open task lives in the URL (`?task=<id>`), so it can be linked to. Next
 * keeps `useSearchParams` in step with the native history methods.
 */
export function useTaskUrl(current: string | null) {
  /** The ticket last opened from, and where it was. */
  const [origin, setOrigin] = useState<{ taskId: string; rect: DOMRect }>();
  /** True if we added the history entry, so closing can simply go back. */
  const pushed = useRef(false);

  const open = useCallback((taskId: string, rect: DOMRect) => {
    setOrigin({ taskId, rect });
    pushed.current = true;
    window.history.pushState(null, "", `?task=${encodeURIComponent(taskId)}`);
  }, []);

  const close = useCallback(() => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // A task reached another way (a link, a notification) has no ticket to grow from.
  // Not cleared on close: the sheet still needs it to shrink back.
  const from = origin?.taskId === current ? origin?.rect : undefined;

  return { from, open, close };
}
