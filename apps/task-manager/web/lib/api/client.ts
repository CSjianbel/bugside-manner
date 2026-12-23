/**
 * The one way the web app talks to the gateway: sends the session cookie,
 * checks responses against the shared contracts and turns every failure into
 * an `ApiError` whose message is safe to show.
 */
import {
  APP_VERSION_HEADER,
  ErrorResponse,
  ValidationErrorDetails,
  type ErrorCode,
} from "@task-manager/shared/contracts";
import type { z } from "zod";
import { announceSessionExpired } from "@/lib/session/session-events";

export type ApiErrorCode = ErrorCode | "NETWORK_ERROR";

const UNREACHABLE = "We couldn't reach the server. Check your connection and try again.";
const UNREADABLE = "The server sent a reply we couldn't read. Try again in a moment.";

interface ApiErrorInit {
  status: number;
  code: ApiErrorCode;
  message: string;
  requestId?: string;
  fieldErrors?: Record<string, string[]>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly requestId?: string;
  readonly fieldErrors: Record<string, string[]>;

  constructor({ status, code, message, requestId, fieldErrors = {} }: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fieldErrors = fieldErrors;
  }
}

/** It isn't there, or we may not know that it is: the API doesn't say which. */
export const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

interface ApiFetchOptions<T> {
  method?: string;
  body?: unknown;
  schema?: z.ZodType<T>;
  /** Aborting counts as not reaching the server. */
  signal?: AbortSignal;
}

export async function apiFetch<T = unknown>(
  path: string,
  { method = "GET", body, schema, signal }: ApiFetchOptions<T> = {},
): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
  const hasBody = body !== undefined;
  // Logged by the gateway, so support can tell when a browser runs an old version.
  const headers: Record<string, string> = {
    [APP_VERSION_HEADER]: process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown",
  };
  if (hasBody) headers["content-type"] = "application/json";

  let response: Response;
  let text: string;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      credentials: "include",
      headers,
      body: hasBody ? JSON.stringify(body) : undefined,
      signal,
    });
    text = await response.text();
  } catch {
    throw new ApiError({ status: 0, code: "NETWORK_ERROR", message: UNREACHABLE });
  }

  if (!response.ok) {
    const error = toApiError(response.status, text);
    // A wrong password is also a 401, but there is no session to lose.
    if (error.status === 401 && error.code !== "INVALID_CREDENTIALS") announceSessionExpired();
    throw error;
  }

  if (response.status === 204) return undefined as T;

  const json = parseJson(text);
  const parsed = json !== undefined && schema ? schema.safeParse(json) : undefined;
  if (json === undefined || parsed?.success === false) {
    const requestId = response.headers.get("x-request-id") ?? undefined;
    // Field paths only: response values can hold personal data.
    console.error("api response did not match the contract", {
      method,
      path,
      status: response.status,
      requestId,
      invalidFields: parsed?.error?.issues.map((issue) => issue.path.join(".")),
    });
    throw new ApiError({
      status: response.status,
      code: "INTERNAL",
      message: UNREADABLE,
      requestId,
    });
  }
  return parsed ? parsed.data! : (json as T);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Reads the contract error body, falling back for proxies, crashes and HTML pages. */
function toApiError(status: number, text: string): ApiError {
  const body = ErrorResponse.safeParse(parseJson(text));
  if (!body.success) {
    return new ApiError({
      status,
      code: status === 401 ? "UNAUTHENTICATED" : "INTERNAL",
      message: "Something went wrong on our side. Try again in a moment.",
    });
  }
  const { code, message, requestId, details } = body.data.error;
  const validation = ValidationErrorDetails.safeParse(details);
  return new ApiError({
    status,
    code,
    message,
    requestId,
    fieldErrors: validation.success ? validation.data.fieldErrors : {},
  });
}
