import { useId, type ReactNode } from "react";

/** One part of the report: its name on the left, what it says on the right. */
export function Row({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-7 gap-y-1.5 border-t border-line py-5 sm:grid-cols-[7rem_minmax(0,1fr)]"
    >
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      <div className="min-w-0 break-words">{children}</div>
    </section>
  );
}
