import { useId, type ReactNode } from "react";

/** One part of the tool's side: its name on the left, what it says on the right. */
export function Row({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-6 gap-y-2 border-t border-line py-6 sm:grid-cols-[8rem_minmax(0,1fr)]"
    >
      <h2 id={id} className="font-bold">
        {title}
      </h2>
      <div className="min-w-0 break-words">{children}</div>
    </section>
  );
}
