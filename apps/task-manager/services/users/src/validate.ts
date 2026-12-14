import { HttpError, validationDetails } from "@task-manager/shared";
import type { z } from "zod";

/** Parses a body, query or params with a contract schema, or throws `400 VALIDATION_FAILED`. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      400,
      "VALIDATION_FAILED",
      "Request validation failed",
      validationDetails(result.error),
    );
  }
  return result.data;
}
