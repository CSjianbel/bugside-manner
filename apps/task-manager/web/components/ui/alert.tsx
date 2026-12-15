import { clsx } from "clsx";
import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

interface AlertProps {
  children: ReactNode;
  /** Follow-up such as a retry or dismiss button. */
  action?: ReactNode;
  className?: string;
}

export function Alert({ children, action, className }: AlertProps) {
  return (
    <div
      role="alert"
      className={clsx(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-field border border-brick/40 bg-brick-wash px-4 py-3",
        className,
      )}
    >
      <p className="flex min-w-0 flex-1 basis-56 items-start gap-2.5 text-ui font-normal">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4.5 shrink-0 text-brick" />
        <span>{children}</span>
      </p>
      {action}
    </div>
  );
}
