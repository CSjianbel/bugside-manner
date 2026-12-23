"use client";

import { useCallback, useState } from "react";

/** The board's problem messages, one per thing that went wrong, so none hides another. */
export function useNotices() {
  const [byKey, setByKey] = useState<Record<string, string>>({});

  const report = useCallback(
    (key: string, message: string) => setByKey((all) => ({ ...all, [key]: message })),
    [],
  );
  const clearNotice = useCallback(
    (key: string) =>
      setByKey((all) => {
        if (!(key in all)) return all;
        const rest = { ...all };
        delete rest[key];
        return rest;
      }),
    [],
  );
  /** Every notice about one task. Their keys are `<taskId>:<what>`. */
  const clearTaskNotices = useCallback(
    (taskId: string) =>
      setByKey((all) =>
        Object.fromEntries(Object.entries(all).filter(([key]) => !key.startsWith(`${taskId}:`))),
      ),
    [],
  );
  const clearNotices = useCallback(() => setByKey({}), []);

  return { notices: Object.values(byKey), report, clearNotice, clearTaskNotices, clearNotices };
}
