import type { ErrorRequestHandler } from "express";
import type { Logger } from "pino";
import { HttpError, ServiceCallError } from "@task-manager/shared";

/** Messages we write ourselves, so nothing from the request is echoed back. */
const MESSAGES: Record<string, string> = {
  "entity.too.large": "Request body is too large",
  "charset.unsupported": "Request body charset is not supported",
  "encoding.unsupported": "Request body encoding is not supported",
};

/**
 * Turns the body parser's client errors into VALIDATION_FAILED, which the
 * shared error handler would otherwise report as 500. Mount it right after
 * `express.json()`. Invalid JSON is left alone: the shared handler covers it.
 */
export function bodyErrors(log: Logger): ErrorRequestHandler {
  return (err, _req, _res, next) => {
    if (!isBodyClientError(err) || err.type === "entity.parse.failed") {
      next(err);
      return;
    }
    const message = MESSAGES[err.type ?? ""] ?? "Request body could not be read";
    log.warn(
      { reason: err.type ?? "unreadable", parserStatus: err.status },
      "request body rejected",
    );
    next(
      new HttpError(400, "VALIDATION_FAILED", message, {
        formErrors: [message],
        fieldErrors: {},
      }),
    );
  };
}

/**
 * A parser error has a `type`, or (a corrupt compressed body) only `expose`.
 * Our own errors keep their status and code.
 */
function isBodyClientError(err: unknown): err is { type?: string; status: number } {
  if (typeof err !== "object" || err === null) return false;
  if (err instanceof HttpError || err instanceof ServiceCallError) return false;
  const { type, status, expose } = err as { type?: unknown; status?: unknown; expose?: unknown };
  if (typeof status !== "number" || status < 400 || status >= 500) return false;
  return typeof type === "string" || expose === true;
}
