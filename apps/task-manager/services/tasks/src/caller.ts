import { getContext, HttpError, Id } from "@task-manager/shared";

/**
 * The caller's user ID from `x-user-id`, or 401. It must be a UUID because it
 * goes into the path of the membership check.
 */
export function requireCaller(): string {
  const caller = Id.safeParse(getContext()?.userId);
  if (!caller.success) throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
  return caller.data.toLowerCase();
}
