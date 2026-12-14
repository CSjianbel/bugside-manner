import type { ErrorRequestHandler } from "express";
import { z } from "zod";
import { HttpError, ServiceCallError } from "@task-manager/shared";

// `code` is any string, so a code the gateway doesn't know yet still passes through.
const UpstreamErrorBody = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});

/**
 * A service saying the resource is missing. A 404 without the standard body
 * (e.g. a wrong base URL) does not count.
 */
export function isUpstreamNotFound(err: unknown): boolean {
  if (!(err instanceof ServiceCallError) || err.status !== 404) return false;
  const parsed = UpstreamErrorBody.safeParse(err.body);
  return parsed.success && parsed.data.error.code === "NOT_FOUND";
}

/**
 * Passes a service's 4xx on to the browser. Everything else, including a 4xx
 * without the standard error body, is left to the shared handler (502).
 */
export const passThroughClientErrors: ErrorRequestHandler = (err, _req, _res, next) => {
  if (err instanceof ServiceCallError && err.status && err.status >= 400 && err.status < 500) {
    const parsed = UpstreamErrorBody.safeParse(err.body);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      next(new HttpError(err.status, code, message, details));
      return;
    }
  }
  next(err);
};

/** Checks a 2xx body against its contract. A mismatch counts as an upstream failure. */
export function parseUpstream<T extends z.ZodType>(
  schema: T,
  body: unknown,
  call: { service: string; method: string; path: string },
): z.output<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    // The error gets logged, so it carries only issue paths and codes: the
    // body may hold a token or a hash.
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.code}`).join(", ");
    throw new ServiceCallError(call.service, call.method, call.path, 200, undefined, {
      cause: new Error(issues),
    });
  }
  return parsed.data;
}
