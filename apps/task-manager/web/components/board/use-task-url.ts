"use client";

import { useCallback, useRef, useState } from "react";

/**
 * The open task lives in the URL (`?task=<id>`), so it can be linked to. Next
 * keeps `useSearchParams` in step with the native history methods.
 */
export function useTaskUrl() {
  /** The ticket it was opened from. */
  const [from, setFrom] = useState<DOMRect>();
  /** True if we added the history entry, so closing can simply go back. */
  const pushed = useRef(false);

  const open = useCallback((taskId: string, rect: DOMRect) => {
    setFrom(rect);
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

  return { from, open, close };
}
