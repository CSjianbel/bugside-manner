import type { z } from "zod";
import { HttpError, validationDetails } from "@task-manager/shared";

/** Validates browser input at the edge, before any service is called. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "VALIDATION_FAILED",
      "Request validation failed",
      validationDetails(parsed.error),
    );
  }
  return parsed.data;
}
