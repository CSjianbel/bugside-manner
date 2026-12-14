import { getContext, HttpError } from "@task-manager/shared";

/**
 * The caller's id (from `x-user-id`, put in the request context by
 * `requestContext`), or throws `401 UNAUTHENTICATED`. Call it before
 * validating input, so an unidentified caller learns nothing about the route.
 */
export function requireUserId(): string {
  const userId = getContext()?.userId;
  if (!userId) {
    throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
  }
  return userId;
}
