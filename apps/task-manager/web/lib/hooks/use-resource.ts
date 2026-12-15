"use client";

import { useCallback, useEffect, useState } from "react";

export type Resource<T> =
  { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: unknown };

/**
 * Loads something on mount, with a way to try again.
 * `load` must be stable (module-level or memoised), or it will reload forever.
 */
export function useResource<T>(
  load: () => Promise<T>,
): Resource<T> & { reload: () => void; update: (change: (data: T) => T) => void } {
  const [resource, setResource] = useState<Resource<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    load().then(
      (data) => {
        if (!stale) setResource({ status: "ready", data });
      },
      (error: unknown) => {
        if (!stale) setResource({ status: "error", error });
      },
    );
    return () => {
      stale = true;
    };
  }, [load, attempt]);

  const reload = useCallback(() => {
    setResource({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Changes loaded data in place, e.g. to add what the user just created, without a reload. */
  const update = useCallback((change: (data: T) => T) => {
    setResource((current) =>
      current.status === "ready" ? { status: "ready", data: change(current.data) } : current,
    );
  }, []);

  return { ...resource, reload, update };
}
