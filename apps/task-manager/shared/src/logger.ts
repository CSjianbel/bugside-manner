import { pino, type Logger } from "pino";
import { getContext } from "./request-context.js";

export type { Logger };

/**
 * JSON logger for one service. Every line gets `service`, and, inside a
 * request, `requestId` and `userId` from the request context.
 */
export function createLogger(service: string): Logger {
  return pino({
    level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    mixin() {
      const ctx = getContext();
      if (!ctx) return {};
      return ctx.userId
        ? { requestId: ctx.requestId, userId: ctx.userId }
        : { requestId: ctx.requestId };
    },
  });
}
