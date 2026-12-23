import { clsx } from "clsx";
import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  /** Ignores presses but keeps keyboard focus, which `disabled` would drop. */
  pending?: boolean;
  /** Fills the foot of a tag. */
  strip?: boolean;
}

export function Button({
  pending = false,
  strip = false,
  type = "button",
  onClick,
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
        "text-paper",
        strip ? "strip" : "h-11 shrink-0 rounded-md px-5 font-semibold transition-colors",
        pending ? "cursor-progress bg-ink-soft" : "cursor-pointer bg-ink hover:bg-ink-soft",
      )}
      {...props}
    />
  );
}
