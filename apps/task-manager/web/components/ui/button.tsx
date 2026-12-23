import { clsx } from "clsx";
import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, Ref } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "quiet";
  /**
   * Shows a spinner and ignores presses. Uses aria-disabled rather than
   * disabled, so a keyboard user's focus stays on the button.
   */
  pending?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "primary",
  pending = false,
  type = "button",
  className,
  disabled,
  onClick,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={pending || undefined}
      onClick={(event) => {
        // Stops the form submitting too: Enter in a field clicks the default button.
        if (pending) event.preventDefault();
        else onClick?.(event);
      }}
      className={clsx(
        "inline-flex h-11 items-center justify-center gap-2 rounded-control px-5 font-display text-ui font-semibold transition-colors duration-150",
        "disabled:cursor-not-allowed disabled:opacity-70 aria-disabled:cursor-progress aria-disabled:opacity-70",
        variant === "primary" && "bg-ink text-paper enabled:not-aria-disabled:hover:bg-ink-raised",
        variant === "quiet" &&
          "border border-control bg-paper text-ink enabled:not-aria-disabled:hover:bg-fog",
        className,
      )}
      {...props}
    >
      {pending && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
