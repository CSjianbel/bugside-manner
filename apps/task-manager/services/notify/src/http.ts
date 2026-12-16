/** Small request helpers shared by the route handlers. */
import type { z } from "zod";
import { getContext, HttpError, validationDetails } from "@task-manager/shared";

/** The caller's ID from `x-user-id`; 401 if the request has none. */
export function requireCallerId(): string {
  const userId = getContext()?.userId;
  if (!userId) throw new HttpError(401, "UNAUTHENTICATED", "Authentication required");
  return userId;
}

/** Parses input with a contract schema; 400 with field errors if it doesn't match. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      400,
      "VALIDATION_FAILED",
      "Invalid request",
      validationDetails(result.error),
    );
  }
  return result.data;
}
