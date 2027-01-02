import { clsx } from "clsx";
import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Ignores presses but keeps keyboard focus, which `disabled` would drop. */
  pending?: boolean;
}

export function Button({
  pending = false,
  type = "button",
  onClick,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      aria-disabled={pending || undefined}
      onClick={(event) => {
        // Also stops the form submitting: Enter in a field clicks this button.
        if (pending) event.preventDefault();
        else onClick?.(event);
      }}
      className={clsx(
        "h-11.5 shrink-0 rounded-xl px-5.5 font-semibold text-paper transition",
        pending
          ? "cursor-progress bg-ink-soft"
          : "cursor-pointer bg-action hover:bg-action-deep active:scale-97",
        className,
      )}
      {...props}
    />
  );
}
