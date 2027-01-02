import { clsx } from "clsx";
import Link from "next/link";
import { ViewTransition, type ReactNode } from "react";

interface ShellProps {
  title: string;
  /** For a page that shows something more useful than its title. */
  hideTitle?: boolean;
  /** Shows the way back to an empty form. */
  newCase?: boolean;
  /** What is on the deep blue, under the title. */
  children?: ReactNode;
  /** What is on the light sheet below it. Without one, the blue fills the page. */
  sheet?: ReactNode;
}

/** Every page: the top bar and the case on deep blue, and what was found on a light sheet. */
export const Shell = ({ title, hideTitle, newCase = false, children, sheet }: ShellProps) => (
  // Keep these two outermost: React animates an arriving page only if they come before any element of it.
  <>
    {/* The names let one page turn into the next; the motion is in globals.css. */}
    <ViewTransition name="stage" share="morph" default="none">
      <div className={clsx("stage text-paper", sheet ? "pb-14" : "flex-1 pb-12")}>
        <div className="wrap">
          <nav aria-label="Main" className="flex h-16 items-center justify-between gap-4 md:h-19">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-lg font-semibold underline-offset-4 font-stretch-108% hover:underline"
            >
              <Mark />
              Bugside Manner
            </Link>
            {newCase && (
              <Link
                href="/"
                className="flex h-10 items-center rounded-xl border border-edge px-4 font-medium transition-colors hover:border-ceil hover:bg-stage-raised"
              >
                New case
              </Link>
            )}
          </nav>
          <h1
            className={
              hideTitle
                ? "sr-only"
                : "pt-[4.5vh] pb-7 text-title font-semibold text-balance font-stretch-112%"
            }
          >
            {title}
          </h1>
          {children}
        </div>
      </div>
    </ViewTransition>
    {sheet && (
      <ViewTransition enter="sheet" exit="sheet" default="none">
        <div className="relative -mt-6.5 flex-1 rounded-t-[1.625rem] bg-sheet pt-9 pb-20 md:pt-11.5">
          <div className="wrap">{sheet}</div>
        </div>
      </ViewTransition>
    )}
  </>
);

/** A triage tag with the legs and antennae of a bug. Also in app/icon.svg. */
const Mark = () => (
  <svg aria-hidden="true" viewBox="2.75 1 26.5 29" className="h-6.5 text-ceil">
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
