"use client";

import { useLayoutEffect, useRef, type FocusEvent } from "react";

/**
 * A ticket that changes column is a new element, which would drop a keyboard
 * user's focus. This puts it back on the same control of the same ticket.
 * Spread the result on an element around the board.
 */
export function useCardFocus() {
  const last = useRef<{ element: Element; selector: string }>(null);

  useLayoutEffect(() => {
    const held = last.current;
    if (!held || held.element.isConnected || document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(held.selector)?.focus();
  });

  return {
    onFocus(event: FocusEvent) {
      const element = event.target;
      const id = element.closest<HTMLElement>("[data-card]")?.dataset.card;
      const control = element.hasAttribute("data-opener")
        ? "[data-opener]"
        : '[aria-haspopup="menu"]';
      last.current = id ? { element, selector: `[data-card="${id}"] ${control}` } : null;
    },
  };
}
