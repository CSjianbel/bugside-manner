/** Works out where everything in the trace goes. Positions across are shares of the width, 0 to 1. */
import type { Source, Step } from "@triage/server/contracts";
import { duration, secondsBetween } from "./time";

/** In the order of the lanes. The type makes sure that no source is forgotten. */
export const LANE_NAMES: Record<Source, string> = {
  case: "Case",
  code: "Code",
  database: "Database",
  logs: "Logs",
  health: "Health",
};
export const LANES = Object.keys(LANE_NAMES) as Source[];

/** "1 step", "3 steps". */
export const stepCount = (steps: number) => `${steps} ${steps === 1 ? "step" : "steps"}`;

export type TracedStep = Step & { source: Source };

/** Cases saved before steps had a source have no trace: it would have to be guessed. */
export const canTrace = (steps: Step[]): steps is TracedStep[] =>
  steps.every(({ source }) => source !== undefined);

/** Steps by their place in the list, both ends included. */
export type StepRange = { from: number; to: number };

/** One step, or several in the same lane that would overlap. */
export type Mark = StepRange & { lane: number; start: number; end: number };

/** How close two marks can be, in px, before they become one. */
const MARK_GAP = 15;
/** How wide the curve between two lanes is at most, in px. */
const CURVE = 26;
/** The line is drawn in a box this wide and one unit high per lane, then stretched. */
export const LINE_WIDTH = 1000;
/** A run starts with this much room, so the first steps don't race across. */
const SHORTEST_RUN = 24;
const TICK_SECONDS = [5, 10, 15, 30, 60, 120, 300];
const TICK_GAP = 84;

/** The seconds the whole width stands for. A running case keeps room ahead of it. */
export const spanOf = (end: number, running: boolean) =>
  running ? Math.max(SHORTEST_RUN, end / 0.86) : Math.max(end, 1);

export function layOut(
  steps: TracedStep[],
  startedAt: string,
  end: number,
  span: number,
  width: number,
) {
  const points = steps.map((step) => ({
    x: Math.min(secondsBetween(startedAt, step.at) / span, 1),
    lane: LANES.indexOf(step.source),
  }));

  const marks: Mark[] = [];
  points.forEach(({ x, lane }, i) => {
    const last = marks.at(-1);
    if (last?.lane === lane && (x - last.end) * width < MARK_GAP) {
      last.to = i;
      last.end = x;
    } else {
      marks.push({ from: i, to: i, lane, start: x, end: x });
    }
  });

  return {
    points,
    marks,
    line: drawLine([...points, { x: end / span, lane: points.at(-1)?.lane ?? 0 }], width),
  };
}

/** Starts at the case, stays in a lane while the agent works there, and crosses when it moves on. */
function drawLine(points: { x: number; lane: number }[], width: number): string {
  let path = "M0 0";
  let from = { x: 0, lane: 0 };
  for (const to of points) {
    if (to.lane !== from.lane) {
      const curve = Math.min(CURVE / width, (to.x - from.x) * 0.8);
      const [start, middle, end] = [to.x - curve, to.x - curve / 2, to.x].map(unit);
      path += `H${start}C${middle} ${from.lane} ${middle} ${to.lane} ${end} ${to.lane}`;
    } else {
      path += `H${unit(to.x)}`;
    }
    from = to;
  }
  return path;
}

const unit = (x: number) => Number((x * LINE_WIDTH).toFixed(2));

/** Times along the foot: as many as fit, none so near the end that it would be cut off. */
export function ticksFor(span: number, width: number): { x: number; label: string }[] {
  const every =
    TICK_SECONDS.find((seconds) => (seconds / span) * width >= TICK_GAP) ?? TICK_SECONDS.at(-1)!;
  const ticks = [];
  for (let s = 0; s === 0 || (1 - s / span) * width > 24; s += every) {
    ticks.push({ x: s / span, label: s >= 60 && s % 60 === 0 ? `${s / 60} min` : duration(s) });
  }
  return ticks;
}
