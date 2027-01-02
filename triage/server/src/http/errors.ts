import type { ErrorRequestHandler } from "express";
import type { Logger } from "pino";
import { MESSAGE_TOO_LONG, type ErrorResponse } from "../contracts.js";

/** An error with an HTTP status and a stable code, safe to show to the caller. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Errors Express's body parser raises before a route runs, by their `type`. */
const BODY_ERRORS: Record<string, HttpError> = {
  "entity.too.large": new HttpError(413, "TOO_LARGE", MESSAGE_TOO_LONG),
  "entity.parse.failed": new HttpError(400, "INVALID_JSON", "The request body is not valid JSON."),
};

/** Turns any thrown error into the one JSON error body. */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    const known =
      err instanceof HttpError ? err : BODY_ERRORS[(err as { type?: string })?.type ?? ""];
    if (known) {
      send(known.status, known.code, known.message);
      return;
    }
    // Anything else Express refuses, such as a badly encoded address or charset.
    const { status } = (err ?? {}) as { status?: unknown };
    if (typeof status === "number" && status >= 400 && status < 500) {
      send(status, "BAD_REQUEST", "The request could not be read.");
      return;
    }
    log.error({ err }, "unhandled error");
    send(500, "INTERNAL", "Something went wrong in the triage server. Its log has the details.");

    function send(status: number, code: string, message: string) {
      res.status(status).json({ error: { code, message } } satisfies ErrorResponse);
    }
  };
}
