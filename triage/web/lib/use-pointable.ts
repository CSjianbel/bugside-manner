"use client";

import { useEffect, useRef } from "react";
import type { StepRange } from "./trace-layout";

/**
 * Props for something that highlights steps while it is pointed at. The
 * browser doesn't say that the pointer left when the element itself is removed,
 * as when a run ends, so that counts as leaving too.
 */
export function usePointable(range: StepRange, onPoint: (range?: StepRange) => void) {
  const leave = useRef<() => void>(undefined);
  useEffect(() => () => leave.current?.(), []);
  return {
    onMouseEnter() {
      leave.current = () => {
        leave.current = undefined;
        onPoint();
      };
      onPoint(range);
    },
    onMouseLeave() {
      leave.current?.();
    },
  };
}
