import type { Request } from "express";
import { APP_VERSION_HEADER } from "@task-manager/shared";

const MAX_APP_VERSION = 64;
const MAX_USER_AGENT = 256;

/**
 * Which app version and browser made a request, for the request log line.
 * Anyone can send anything here, so the values are only ever logged. A missing
 * one is left out.
 */
export function clientSignals(req: Request): { appVersion?: string; userAgent?: string } {
  return {
    appVersion: clean(req.header(APP_VERSION_HEADER), MAX_APP_VERSION),
    userAgent: clean(req.header("user-agent"), MAX_USER_AGENT),
  };
}

/** Hides email addresses, which some mail apps and bots put in their user agent, then cuts. */
function clean(value: string | undefined, maxLength: number): string | undefined {
  return (
    value
      // Bounds the work the pattern can do on a huge header.
      ?.slice(0, 1024)
      // Before the cut, or an address across the limit would keep its first half.
      .replace(/[^\s@]+@[^\s@]+/g, "***")
      .slice(0, maxLength) || undefined
  );
}
