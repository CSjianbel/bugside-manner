/**
 * Shared building blocks for every API contract.
 *
 * This folder must stay browser-safe: it may import only `zod`. The web app
 * imports it through `@task-manager/shared/contracts`.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Every ID in the system is a UUID string (any version; generated as v4). */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/** Timestamps in responses: ISO-8601 in UTC with a `Z`, e.g. `2026-12-15T09:30:00.000Z`. */
export const Timestamp = z.iso.datetime();
export type Timestamp = z.infer<typeof Timestamp>;

/** Calendar dates without time (task due dates): `YYYY-MM-DD`. */
export const DateOnly = z.iso.date();
export type DateOnly = z.infer<typeof DateOnly>;

/** Email: trimmed, lowercased, validated, at most 255 characters. */
export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .pipe(z.email({ message: "Enter a valid email address" }));
export type Email = z.infer<typeof Email>;

/** `{ id }` route params, used by every `/:id` route. */
export const IdParams = z.object({ id: Id });
export type IdParams = z.infer<typeof IdParams>;

/**
 * Boolean query-string flag. Accepts only the strings `"true"` and `"false"`
 * (query strings have no booleans), so `?unread=yes` is a validation error.
 */
export const QueryBoolean = z.enum(["true", "false"]).transform((v) => v === "true");

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/** Every list response is wrapped as `{ items: [...] }` so fields can be added later. */
export function listOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item) });
}
export type ListOf<T> = { items: T[] };

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const ErrorCode = z.enum([
  /** 400: body, query or params failed the zod schema. `details` is `ValidationErrorDetails`. */
  "VALIDATION_FAILED",
  /** 400: body is not valid JSON. */
  "INVALID_JSON",
  /** 401: no or invalid session (gateway) / no `x-user-id` header (internal services). */
  "UNAUTHENTICATED",
  /** 401: login failed. Same for unknown email and wrong password. */
  "INVALID_CREDENTIALS",
  /** 403: caller is allowed to see the resource but not to do this (e.g. non-OWNER adds a member). */
  "FORBIDDEN",
  /** 404: resource or route not found, or the caller may not know it exists. */
  "NOT_FOUND",
  /** 409: unique constraint, e.g. email already registered, user already a member. */
  "CONFLICT",
  /** 422: the assignee is not a member of the task's team. */
  "ASSIGNEE_NOT_MEMBER",
  /** 502: a downstream service failed (5xx, timeout, network). */
  "UPSTREAM_ERROR",
  /** 500: unexpected error. */
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Field-level validation errors, the output of `z.flattenError`. */
export const ValidationErrorDetails = z.object({
  formErrors: z.array(z.string()),
  fieldErrors: z.record(z.string(), z.array(z.string())),
});
export type ValidationErrorDetails = z.infer<typeof ValidationErrorDetails>;

/** The one error body every service and the gateway return. */
export const ErrorResponse = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponse>;

/** Builds the `details` for a `VALIDATION_FAILED` error from a zod error. */
export function validationDetails(error: z.ZodError): ValidationErrorDetails {
  const flat = z.flattenError(error);
  return {
    formErrors: flat.formErrors,
    fieldErrors: flat.fieldErrors as Record<string, string[]>,
  };
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export const HealthResponse = z.object({ status: z.literal("ok") });
export type HealthResponse = z.infer<typeof HealthResponse>;

export const ReadyResponse = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.record(z.string(), z.enum(["ok", "fail"])),
});
export type ReadyResponse = z.infer<typeof ReadyResponse>;
