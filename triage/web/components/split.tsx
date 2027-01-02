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
              <Mark />
              Bugside Manner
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

/** A triage tag with the legs and antennae of a bug. Also in app/icon.svg. */
const Mark = () => (
  <svg aria-hidden="true" viewBox="2.75 1 26.5 29" className="h-8">
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      d="M13 8l-3-5M19 8l3-5M9 15H4M9 20.5H4M9 26H4M23 15h5M23 20.5h5M23 26h5"
    />
    <path
      fill="currentColor"
      fillRule="evenodd"
      d="M12.5 7h7L24 11.5V29H8V11.5zM16 11a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"
    />
  </svg>
);
