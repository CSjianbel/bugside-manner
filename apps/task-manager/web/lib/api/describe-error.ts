import { ApiError } from "./client";

/** What to tell the user: what happened, and what to do about it. */
export function describeError(error: unknown): string {
  // 5xx messages are written for logs, not people.
  if (!(error instanceof ApiError) || error.status >= 500) {
    return "Something went wrong on our side. Try again in a moment.";
  }
  return error.message;
}
