import type { ErrorRequestHandler } from "express";
import { HttpError } from "@task-manager/shared";

const MESSAGES: Record<number, string> = {
  413: "Request body is too large",
  415: "Unsupported request body encoding or charset",
};

/**
 * Keeps the 4xx on errors Express raises for a bad request, which the shared
 * handler would report as 500. Their own messages are not passed on.
 */
export const handleRequestErrors: ErrorRequestHandler = (err, _req, _res, next) => {
  const { status, type, expose } = (err ?? {}) as {
    status?: unknown;
    type?: unknown;
    expose?: unknown;
  };
  if (typeof status === "number" && status >= 400 && status < 500) {
    // body-parser errors carry a `type`, except a corrupt compressed body, which only
    // has `expose`. The shared handler already turns a parse failure into INVALID_JSON.
    if (typeof type === "string" ? type !== "entity.parse.failed" : expose === true) {
      next(new HttpError(status, "VALIDATION_FAILED", MESSAGES[status] ?? "Invalid request body"));
      return;
    }
    // A path with malformed percent-encoding.
    if (err instanceof URIError) {
      next(new HttpError(status, "VALIDATION_FAILED", "Invalid request path"));
      return;
    }
  }
  next(err);
};
