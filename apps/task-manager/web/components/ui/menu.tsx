"use client";

import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

interface MenuProps {
  /** Accessible name of the trigger button. */
  label: string;
  trigger: ReactNode;
  /** Non-interactive context shown above the items. */
  header?: ReactNode;
  items: MenuItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Width of the panel. It hangs from the trigger's right edge. */
  panelWidth?: "w-48" | "w-64";
}

/** A dropdown following the ARIA menu button pattern: arrows move, Escape returns focus. */
export function Menu({
  label,
  trigger,
  header,
  items,
  open,
  onOpenChange,
  panelWidth = "w-64",
}: MenuProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [startAtEnd, setStartAtEnd] = useState(false);

  const itemElements = useCallback(
    () => [...(listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])],
    [],
  );

  useEffect(() => {
    if (!open) return;
    const elements = itemElements();
    elements[startAtEnd ? elements.length - 1 : 0]?.focus();

    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
    // Only when it opens: re-renders must not steal focus.
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      onOpenChange(false);
      buttonRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      // The focused item is about to unmount, so tab onwards from the trigger.
      if (open) {
        buttonRef.current?.focus();
        onOpenChange(false);
      }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!open) {
      setStartAtEnd(event.key === "ArrowUp" || event.key === "End");
      onOpenChange(true);
      return;
    }
    const elements = itemElements();
    const current = elements.indexOf(document.activeElement as HTMLElement);
    const target = {
      ArrowDown: (current + 1) % elements.length,
      // current is -1 when the panel itself has focus.
      ArrowUp: current > 0 ? current - 1 : elements.length - 1,
      Home: 0,
      End: elements.length - 1,
    }[event.key as "ArrowDown" | "ArrowUp" | "Home" | "End"];
    elements[target]?.focus();
  }

  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        onClick={() => {
          setStartAtEnd(false);
          onOpenChange(!open);
        }}
        className="flex h-11 min-w-11 items-center justify-center gap-2 rounded-control px-1.5 transition-colors duration-150 hover:bg-fog-deep"
      >
        {trigger}
      </button>
      {open && (
        // Focusable, so pressing the header keeps focus inside and Escape still works.
        <div
          tabIndex={-1}
          className={clsx(
            "menu-panel absolute top-full right-0 z-20 mt-2 rounded-menu border border-line bg-paper p-1.5 shadow-float",
            panelWidth,
          )}
        >
          {header}
          <div ref={listRef} id={id} role="menu" aria-label={label}>
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                // aria-disabled, not disabled, so focus isn't thrown away.
                aria-disabled={item.disabled || undefined}
                onClick={() => {
                  if (item.disabled) return;
                  // Back to the trigger first, so focus survives the menu closing.
                  buttonRef.current?.focus();
                  item.onSelect();
                }}
                className={clsx(
                  "flex h-10 w-full items-center gap-2.5 rounded-field px-2.5 text-left text-ui hover:bg-fog focus:bg-fog",
                  item.disabled && "cursor-progress text-graphite",
                )}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
