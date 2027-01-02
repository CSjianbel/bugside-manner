import type { CaseView, Step } from "@triage/server/contracts";
import { clsx } from "clsx";
import { duration, secondsBetween } from "@/lib/time";
import { LANE_NAMES, stepCount, type StepRange } from "@/lib/trace-layout";
import { usePointable } from "@/lib/use-pointable";

interface StepsProps {
  view: CaseView;
  hot?: StepRange;
  onPoint: (range?: StepRange) => void;
}

/** The steps as text. While the case runs, the latest is the headline of the page. */
export function Steps({ view, hot, onPoint }: StepsProps) {
  const { steps, status, startedAt } = view;
  const running = status === "running";
  const list = (
    // In the order they happened. The stylesheet puts the latest on top during a run.
    <ol
      aria-label="Steps"
      aria-live={running ? "polite" : undefined}
      className={clsx("steps", running && "steps-running")}
    >
      {steps.map((step, i) => (
        <StepItem
          key={i}
          step={step}
          time={duration(secondsBetween(startedAt, step.at))}
          range={{ from: i, to: i }}
          hot={hot !== undefined && hot.from <= i && i <= hot.to}
          onPoint={onPoint}
        />
      ))}
    </ol>
  );

  if (running) {
    return (
      <>
        {steps.length === 0 && <p className="text-now font-semibold font-stretch-106%">Starting</p>}
        {list}
      </>
    );
  }
  if (steps.length === 0) return null;
  return (
    <details open={status === "failed"} className="group border-t border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 py-5 font-semibold [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className="w-3 transition-transform group-open:rotate-90"
        >
          <path d="M4 2l4.5 4L4 10" fill="none" stroke="currentColor" strokeWidth="2.2" />
        </svg>
        {stepCount(steps.length)}
      </summary>
      {list}
    </details>
  );
}

interface StepItemProps {
  step: Step;
  /** How far into the run it came. */
  time: string;
  range: StepRange;
  hot: boolean;
  onPoint: (range?: StepRange) => void;
}

const StepItem = ({ step: { text, source }, time, range, hot, onPoint }: StepItemProps) => (
  <li data-hot={hot || undefined} {...usePointable(range, onPoint)}>
    <span className="step-text">{text}</span>
    {source && (
      <>
        {" "}
        <span className="step-source">{LANE_NAMES[source]}</span>
      </>
    )}{" "}
    <span className="step-time">{time}</span>
  </li>
);
