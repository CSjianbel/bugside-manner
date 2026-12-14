import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request context. AsyncLocalStorage keeps it available to every function
 * called while handling the request, so nothing has to pass it by hand.
 */
export type RequestContext = {
  requestId: string;
  userId?: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getContext(): RequestContext | undefined {
  return storage.getStore();
}

export const REQUEST_ID_HEADER = "x-request-id";
export const USER_ID_HEADER = "x-user-id";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** Accepts a caller-supplied request ID only if it has a safe shape. */
export function isValidRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID_PATTERN.test(value);
}
