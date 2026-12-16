import { CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Says that the last action worked. The live region is always in the page,
 * because a region added together with its text is often not announced.
 */
export function SuccessNote({ children }: { children?: ReactNode }) {
  return (
    <div aria-live="polite" className={children ? "mt-4" : undefined}>
      {children && (
        <p className="flex items-start gap-2 text-ui font-normal text-pine">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4.5 shrink-0" />
          <span>{children}</span>
        </p>
      )}
    </div>
  );
}
