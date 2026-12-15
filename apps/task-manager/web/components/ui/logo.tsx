import { clsx } from "clsx";

/** Wordmark: an outlined disc handing over to a filled one. Drawn in the text colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-2.5 font-display text-ticket font-bold",
        className,
      )}
    >
      <svg aria-hidden="true" viewBox="0 0 28 18" className="h-4.5 w-7">
        <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="19" cy="9" r="9" fill="currentColor" />
      </svg>
      Task Manager
    </span>
  );
}
