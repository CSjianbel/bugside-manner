"use client";

import { useEffect, useState } from "react";

/** Seconds from one moment to another, never below zero. */
export const secondsBetween = (from: string, to: string | number) =>
  Math.max(0, (new Date(to).getTime() - Date.parse(from)) / 1000);

/** "8 s", "1 min 5 s". */
export function duration(seconds: number): string {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  return minutes > 0 ? `${minutes} min ${whole % 60} s` : `${whole} s`;
}

/** The time, updated every `period` ms. Stands still while `ticking` is false. */
export function useNow(period: number, ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), period);
    return () => clearInterval(timer);
  }, [period, ticking]);
  return now;
}
