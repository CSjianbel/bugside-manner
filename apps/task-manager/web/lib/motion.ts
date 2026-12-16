/**
 * One set of motion constants, so the product moves with one voice.
 * Physical movement (a person or ticket travelling) uses springs; answers to a
 * click use short durations. Reduced motion is handled once, by `MotionConfig`
 * in the app shell, and by the media query in globals.css for CSS animations.
 */
export const spring = {
  /** Something travelling a long way: the handoff. */
  travel: { type: "spring", stiffness: 110, damping: 17 },
  /** A person going from the picker onto a task: quick, with a little weight. */
  handoff: { type: "spring", stiffness: 380, damping: 30 },
  /** A small mark landing: the marigold marker. */
  settle: { type: "spring", stiffness: 420, damping: 14 },
  /** Layout changes: tasks moving between columns, lists reordering. */
  layout: { type: "spring", stiffness: 400, damping: 36 },
} as const;

/** Seconds, for tweens. */
export const duration = {
  quick: 0.16,
  base: 0.24,
} as const;
