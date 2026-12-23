import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import type { Logger } from "pino";
import { HttpError, ServiceCallError, type ErrorBody } from "./errors.js";
import {
  getContext,
  isValidRequestId,
  REQUEST_ID_HEADER,
  runWithContext,
  USER_ID_HEADER,
} from "./request-context.js";

export type RequestContextOptions = {
  /**
   * Whether to read the caller's identity from the `x-user-id` header.
   * Internal services trust it because only the gateway can reach them.
   * The gateway must set this to false: there the header comes from the
   * browser and would let anyone pretend to be anyone.
   */
  trustUserIdHeader: boolean;
  /** Extra fields for the request log line. */
  logFields?: (req: Request) => Record<string, unknown>;
};

/**
 * Starts the request context: keeps a valid incoming request ID or makes a
 * new one, echoes it in the response, and logs one line when the response ends.
 */
export function requestContext(log: Logger, options: RequestContextOptions): RequestHandler {
  return (req, res, next) => {
    const incoming = req.header(REQUEST_ID_HEADER);
    const requestId = isValidRequestId(incoming) ? incoming : randomUUID();
    const userId = options.trustUserIdHeader ? req.header(USER_ID_HEADER) || undefined : undefined;

    res.setHeader(REQUEST_ID_HEADER, requestId);

    runWithContext({ requestId, userId }, () => {
      const start = process.hrtime.bigint();
      res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const fields = {
          method: req.method,
          path: req.originalUrl.split("?")[0],
          status: res.statusCode,
          durationMs: Math.round(durationMs * 10) / 10,
          ...options.logFields?.(req),
        };
        if (res.statusCode >= 500) log.error(fields, "request");
        else if (res.statusCode >= 400) log.warn(fields, "request");
        else log.info(fields, "request");
      });
      next();
    });
  };
}

/** Lets a handler set the user after authenticating (used by the gateway). */
export function setContextUserId(userId: string): void {
  const ctx = getContext();
  if (ctx) ctx.userId = userId;
}

// A fixed message: the path is caller-controlled and already in the request log.
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", "Not found"));
};

// Our own wording: the original messages can repeat parts of the request.
const CLIENT_ERROR_MESSAGES: Record<number, string> = {
  413: "Request body is too large",
  415: "Unsupported request body encoding or charset",
};

/** Turns any thrown error into the standard JSON error body. */
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, _req, res, _next) => {
    const requestId = getContext()?.requestId;
    let status = 500;
    let body: ErrorBody["error"] = {
      code: "INTERNAL",
      message: "Internal server error",
      requestId,
    };

    if (err instanceof HttpError) {
      status = err.status;
      body = { code: err.code, message: err.message, requestId, details: err.details };
    } else if (err instanceof ServiceCallError) {
      status = 502;
      body = { code: "UPSTREAM_ERROR", message: `${err.service} is unavailable`, requestId };
      // Picked fields only: `err.body` is the upstream response and stays out of logs.
      const { service, method, path, message, stack, cause } = err;
      log.error(
        {
          err: { service, method, path, message, stack, cause: (cause as Error)?.message },
          upstreamStatus: err.status,
        },
        "upstream call failed",
      );
    } else if (isBodyParserError(err)) {
      status = 400;
      body = { code: "INVALID_JSON", message: "Request body is not valid JSON", requestId };
    } else if (isClientError(err)) {
      status = err.status;
      const message = CLIENT_ERROR_MESSAGES[status] ?? "Invalid request";
      body = { code: "VALIDATION_FAILED", message, requestId };
    } else {
      log.error({ err }, "unhandled error");
    }

    res.status(status).json({ error: body } satisfies ErrorBody);
  };
}

function isBodyParserError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { type?: string }).type === "entity.parse.failed"
  );
}

/**
 * A 4xx raised by Express or its body parser: oversized or oddly encoded body
 * (`type`), corrupt compressed body (`expose`), or a badly encoded path (`URIError`).
 */
function isClientError(err: unknown): err is { status: number } {
  if (typeof err !== "object" || err === null) return false;
  const { status, type, expose } = err as { status?: unknown; type?: unknown; expose?: unknown };
  if (typeof status !== "number" || status < 400 || status >= 500) return false;
  return typeof type === "string" || expose === true || err instanceof URIError;
}
