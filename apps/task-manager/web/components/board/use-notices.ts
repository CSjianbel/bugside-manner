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
  const clearNotices = useCallback(() => setByKey({}), []);

  return { notices: Object.values(byKey), report, clearNotice, clearNotices };
}
