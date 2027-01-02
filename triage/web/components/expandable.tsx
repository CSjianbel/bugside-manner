import type { ReactNode } from "react";

interface ExpandableProps {
  title: string;
  /** Shown beside the title, also while it is closed. */
  note?: ReactNode;
  open?: boolean;
  children: ReactNode;
}

/** A part of the sheet that the engineer can open and close. */
export const Expandable = ({ title, note, open = false, children }: ExpandableProps) => (
  <details open={open} className="group border-t border-line">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2.5 py-5 [&::-webkit-details-marker]:hidden">
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className="w-3 transition-transform group-open:rotate-90"
      >
        <path d="M4 2l4.5 4L4 10" fill="none" stroke="currentColor" strokeWidth="2.2" />
      </svg>
      <h2 className="font-semibold">{title}</h2>
      {note}
    </summary>
    <div className="min-w-0 break-words">{children}</div>
  </details>
);
