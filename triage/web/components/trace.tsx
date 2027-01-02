"use client";

import type { CaseView } from "@triage/server/contracts";
import { clsx } from "clsx";
import { useEffect, useRef, useState, ViewTransition, type ReactNode, type Ref } from "react";
import { duration, secondsBetween, useNow } from "@/lib/time";
import {
  LANE_NAMES,
  LANES,
  layOut,
  LINE_WIDTH,
  spanOf,
  stepCount,
  ticksFor,
  type Mark,
  type StepRange,
  type TracedStep,
} from "@/lib/trace-layout";
import { usePointable } from "@/lib/use-pointable";
import { useReducedMotion } from "@/lib/use-reduced-motion";

/** Often enough to look smooth: the line moves about a pixel each time. */
const REDRAW_MS = 50;

interface TraceProps {
  view: CaseView;
  steps: TracedStep[];
  /** False while updates aren't arriving: then it isn't known how far the run is. */
  live: boolean;
  hot?: StepRange;
  onPoint: (range?: StepRange) => void;
}

/** The run as one line that moves between the places the agent looked. */
export function Trace({ view, steps, live, hot, onPoint }: TraceProps) {
  const { status, startedAt, finishedAt } = view;
  const running = status === "running";
  const still = useReducedMotion();
  const now = useNow(REDRAW_MS, running && live && !still);
  const [plot, width] = useWidth();
  const [pointing, setPointing] = useState(false);

  // Without motion, the line moves on only when there is a new step.
  const lastStep = steps.length > 0 ? secondsBetween(startedAt, steps.at(-1)!.at) : 0;
  const reached = finishedAt ?? (running && !still ? now : undefined);
  const end = Math.max(lastStep, reached === undefined ? 0 : secondsBetween(startedAt, reached));
  const span = spanOf(end, running);
  const { points, marks, line } = layOut(steps, startedAt, end, span, width);
  const lane = points.at(-1)?.lane ?? 0;

  const point = (range?: StepRange) => {
    setPointing(range !== undefined);
    onPoint(range);
  };
  const isHot = ({ from, to }: StepRange) => hot !== undefined && hot.from <= to && hot.to >= from;
  const only = hot && hot.from === hot.to ? points[hot.from] : undefined;

  return (
    <Lanes
      plot={plot}
      current={running ? lane : undefined}
      counts={LANES.map((source) => steps.filter((step) => step.source === source).length)}
      foot={ticksFor(span, width).map(({ x, label }, i) => (
        <span
          key={label}
          className={clsx("trace-tick", i > 0 && "-translate-x-1/2")}
          style={left(x)}
        >
          {label}
        </span>
      ))}
    >
      <svg viewBox={`0 0 ${LINE_WIDTH} ${LANES.length - 1}`} preserveAspectRatio="none">
        <path d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      {marks.map((mark) => (
        <TraceMark key={mark.from} mark={mark} hot={isHot(mark)} onPoint={point} />
      ))}
      {/* Shows which step it is inside a mark that stands for several. */}
      {only && <span className="trace-pointer" style={place(only.x, only.lane)} />}
      <span
        className={clsx("trace-head", HEAD_COLOR[status], running && live && "trace-beat")}
        style={place(end / span, lane)}
      />
      {pointing && hot && <Label steps={steps} hot={hot} startedAt={startedAt} points={points} />}
    </Lanes>
  );
}

interface TraceMarkProps {
  mark: Mark;
  hot: boolean;
  onPoint: (range?: StepRange) => void;
}

const TraceMark = ({ mark, hot, onPoint }: TraceMarkProps) => (
  <span
    data-testid="mark"
    data-hot={hot || undefined}
    className="trace-mark"
    style={{ ...place(mark.start, mark.lane), "--length": percent(mark.end - mark.start) }}
    {...usePointable({ from: mark.from, to: mark.to }, onPoint)}
  />
);

const HEAD_COLOR = { running: "bg-working", done: "bg-ready", failed: "bg-stop-bright" };

/** The trace before there is a run. The first lane lights up when there is something to send. */
export const EmptyTrace = ({ ready }: { ready: boolean }) => (
  <Lanes current={ready ? 0 : undefined}>
    {ready && <span className="trace-mark" style={place(0, 0)} />}
  </Lanes>
);

interface LanesProps {
  plot?: Ref<HTMLDivElement>;
  /** The lane the agent is in now. */
  current?: number;
  /** How many steps each lane has, for those who can't see the marks. */
  counts?: number[];
  foot?: ReactNode;
  children: ReactNode;
}

/** What is drawn on the lanes is hidden from screen readers: the list of steps says the same. */
const Lanes = ({ plot, current, counts, foot, children }: LanesProps) => (
  <ViewTransition name="trace" share="morph" default="none">
    <figure aria-label="Trace" className="trace">
      <div>
        {LANES.map((source, i) => (
          <p key={source} data-current={i === current || undefined} className="trace-name">
            {LANE_NAMES[source]}
            {counts && <span className="sr-only">: {stepCount(counts[i]!)}</span>}
          </p>
        ))}
      </div>
      <div ref={plot} aria-hidden="true" className="trace-plot">
        {LANES.map((source, i) => (
          <span key={source} className="trace-lane" style={{ "--lane": i }} />
        ))}
        {children}
        {foot && <div className="trace-foot">{foot}</div>}
      </div>
    </figure>
  </ViewTransition>
);

interface LabelProps {
  steps: TracedStep[];
  hot: StepRange;
  startedAt: string;
  points: { x: number; lane: number }[];
}

/** What the mark under the pointer stands for. */
function Label({ steps, hot, startedAt, points }: LabelProps) {
  const [first, last] = [steps[hot.from], steps[hot.to]];
  // A retry can empty the list while the pointer is still on a mark.
  if (!first || !last) return null;
  const time = (step: TracedStep) => duration(secondsBetween(startedAt, step.at));
  const x = (points[hot.from]!.x + points[hot.to]!.x) / 2;
  return (
    <p
      className="trace-label"
      // Shifted by its own share of the width, so it never leaves the trace.
      style={{ ...place(x, points[hot.from]!.lane), "--shift": percent(-x) }}
    >
      {first === last ? (
        <>
          <span className="font-semibold">{time(first)}</span> {first.text}
        </>
      ) : (
        `${stepCount(hot.to - hot.from + 1)}, ${time(first)} to ${time(last)}`
      )}
    </p>
  );
}

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;
const left = (x: number) => ({ left: percent(x) });
const place = (x: number, lane: number) => ({ ...left(x), "--lane": lane });

/** The width decides which marks would overlap and how many times fit below. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width || 1000));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
