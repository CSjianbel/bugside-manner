import Link from "next/link";
import type { ReactNode } from "react";

interface SplitProps {
  title: string;
  /** Sits under the title: the tag. */
  panel?: ReactNode;
  /** Shows the way back to an empty form. */
  newCase?: boolean;
  /** The tool's side of the page. */
  children: ReactNode;
}

/** Every page: the client's side on ceil blue, the tool's side on the sheet. */
export function Split({ title, panel, newCase = false, children }: SplitProps) {
  return (
    <main className="lg:grid lg:grid-cols-[46%_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col bg-ceil px-5 pb-8 sm:px-10 lg:sticky lg:top-0 lg:min-h-dvh">
        <div className="flex w-full flex-1 flex-col lg:ml-auto lg:max-w-[38rem]">
          <nav aria-label="Main" className="flex h-20 shrink-0 items-center justify-between gap-4">
            <Link
              href="/"
              className="flex items-center gap-2.5 font-bold underline-offset-4 hover:underline"
            >
              <TagIcon />
              Support triage
            </Link>
            {newCase && (
              <Link
                href="/"
                className="flex h-11 items-center rounded-md border-2 border-ink px-4 font-semibold transition-colors hover:bg-ink hover:text-paper"
              >
                New case
              </Link>
            )}
          </nav>
          <h1 className="mt-4 mb-7 text-title font-bold text-balance">{title}</h1>
          {panel}
        </div>
      </div>
      <div className="min-w-0 px-5 pt-10 pb-16 sm:px-10 lg:px-14 lg:pt-25">
        <div className="max-w-[44rem]">{children}</div>
      </div>
    </main>
  );
}

const TagIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 22 30" className="h-6">
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M6 0h10l6 6v24H0V6zM11 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"
    />
  </svg>
);
