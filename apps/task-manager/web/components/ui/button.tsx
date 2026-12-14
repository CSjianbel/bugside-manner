import { clsx } from "clsx";
import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "quiet";
  /** Shows a spinner and blocks further presses. */
  pending?: boolean;
}

export function Button({
  variant = "primary",
  pending = false,
  type = "button",
  className,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      className={clsx(
        "inline-flex h-11 items-center justify-center gap-2 rounded-control px-5 font-display text-[0.9375rem] font-semibold transition-colors duration-150",
        "disabled:cursor-progress disabled:opacity-70",
        variant === "primary" && "bg-ink text-paper enabled:hover:bg-ink-raised",
        variant === "quiet" && "border border-control bg-paper text-ink enabled:hover:bg-fog",
        className,
      )}
      {...props}
    >
      {pending && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
