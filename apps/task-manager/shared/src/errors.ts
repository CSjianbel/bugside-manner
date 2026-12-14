/** An error with an HTTP status and a stable code, safe to show to the caller. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** A call to another service failed (non-2xx response, timeout or network error). */
export class ServiceCallError extends Error {
  constructor(
    public readonly service: string,
    public readonly method: string,
    public readonly path: string,
    public readonly status: number | undefined,
    public readonly body: unknown,
    options?: { cause?: unknown },
  ) {
    super(`${service} ${method} ${path} failed${status ? ` with ${status}` : ""}`, options);
    this.name = "ServiceCallError";
  }
}

/** The one error body shape every service returns. */
export type ErrorBody = {
  error: { code: string; message: string; requestId?: string; details?: unknown };
};
