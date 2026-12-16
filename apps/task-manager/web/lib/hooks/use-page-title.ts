"use client";

import { useEffect } from "react";

/**
 * Puts what was loaded into the tab title, in the layout's "… | Task Manager"
 * shape. The route's own title stands until there is something to show.
 */
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} | Task Manager`;
  }, [title]);
}
