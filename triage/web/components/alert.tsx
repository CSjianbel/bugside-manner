import type { ReactNode } from "react";

/** Something went wrong. `action` is the way out, such as a retry button. */
export function Alert({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-4 rounded-md border-l-4 border-stop bg-stop-wash px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64 break-words">{children}</div>
      {action}
    </div>
  );
}
