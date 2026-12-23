/**
 * Public surface under test: `lib/api/client.ts`
 *
 *   apiFetch<T>(path: string, options?: {
 *     method?: string;          // default "GET"
 *     body?: unknown;           // sent as JSON
 *     schema?: z.ZodType<T>;    // contract schema the success body must match
 *   }): Promise<T>              // resolves undefined for 204
 *
 *   class ApiError extends Error {
 *     status: number;           // HTTP status; 0 when the server could not be reached
 *     code: string;             // contract ErrorCode; "NETWORK_ERROR" when status is 0
 *     message: string;          // safe to show to a user
 *     requestId?: string;
 *     fieldErrors: Record<string, string[]>;  // {} when there are none
 *   }
 */
import { ApiMeResponse, ApiTeamListResponse } from "@task-manager/shared/contracts";
import { describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "@/lib/api/client";
import { ada, apiError, fakeGateway, json, networkFailure, noContent } from "./helpers/api";

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => {
      throw new Error("expected the request to fail");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe("apiFetch requests", () => {
  it("calls the gateway on the default base URL with the session cookie", async () => {
    const gateway = fakeGateway({ "GET /api/me": () => json(200, ada) });

    await expect(apiFetch("/api/me", { schema: ApiMeResponse })).resolves.toEqual(ada);

    expect(gateway.calls[0]!.url.href).toBe("http://localhost:4000/api/me");
    expect(gateway.calls[0]!.method).toBe("GET");
    expect(gateway.calls[0]!.credentials).toBe("include");
  });

  it("uses NEXT_PUBLIC_API_URL when it is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://gateway.example.test:9999");
    vi.resetModules();
    const fresh = await import("@/lib/api/client");
    const gateway = fakeGateway({ "GET /api/me": () => json(200, ada) });

    await fresh.apiFetch("/api/me", { schema: ApiMeResponse });

    expect(gateway.calls[0]!.url.href).toBe("http://gateway.example.test:9999/api/me");
  });

  it.each([
    ["a read", "GET", undefined],
    ["a change", "POST", { name: "Harbour crew" }],
  ])("sends the app version with %s", async (_label, method, body) => {
    vi.stubEnv("NEXT_PUBLIC_APP_VERSION", "1.4.2");
    const gateway = fakeGateway({ [`${method} /api/teams`]: () => noContent() });

    await apiFetch("/api/teams", { method, body });

    expect(gateway.calls[0]!.headers.get("x-app-version")).toBe("1.4.2");
  });

  it("sends a body as JSON with a JSON content type", async () => {
    const gateway = fakeGateway({ "POST /api/teams": () => noContent() });

    await apiFetch("/api/teams", { method: "POST", body: { name: "Harbour crew" } });

    expect(gateway.calls[0]!.body).toEqual({ name: "Harbour crew" });
    expect(gateway.calls[0]!.headers.get("content-type")).toMatch(/application\/json/);
    expect(gateway.calls[0]!.credentials).toBe("include");
  });

  it("does not claim a JSON body when there is none", async () => {
    const gateway = fakeGateway({ "POST /api/auth/logout": () => noContent() });

    await apiFetch("/api/auth/logout", { method: "POST" });

    expect(gateway.calls[0]!.headers.has("content-type")).toBe(false);
    expect(gateway.calls[0]!.body).toBeUndefined();
  });

  it("never sends x-user-id or an Authorization header from the browser", async () => {
    const gateway = fakeGateway({ "GET /api/me": () => json(200, ada) });

    await apiFetch("/api/me", { schema: ApiMeResponse });

    expect(gateway.calls[0]!.headers.has("x-user-id")).toBe(false);
    expect(gateway.calls[0]!.headers.has("authorization")).toBe(false);
  });
});

describe("apiFetch responses", () => {
  it("resolves undefined for 204", async () => {
    fakeGateway({ "POST /api/auth/logout": () => noContent() });

    await expect(apiFetch("/api/auth/logout", { method: "POST" })).resolves.toBeUndefined();
  });

  it("accepts an empty list", async () => {
    fakeGateway({ "GET /api/teams": () => json(200, { items: [] }) });

    await expect(apiFetch("/api/teams", { schema: ApiTeamListResponse })).resolves.toEqual({
      items: [],
    });
  });

  it("rejects a success body that does not match the contract", async () => {
    fakeGateway({ "GET /api/me": () => json(200, { id: "not-a-uuid" }) });

    const error = await failure(apiFetch("/api/me", { schema: ApiMeResponse }));

    expect(error.message).toBeTruthy();
    expect(error.message).not.toMatch(/invalid_type|invalid_format|zod|\[\s*\{/i);
  });

  it("rejects a success body that is not JSON", async () => {
    fakeGateway({ "GET /api/me": () => new Response("<html>oops</html>", { status: 200 }) });

    const error = await failure(apiFetch("/api/me", { schema: ApiMeResponse }));

    expect(error.message).not.toMatch(/<html|unexpected token|JSON\.parse/i);
  });
});

describe("apiFetch errors", () => {
  it("carries status, code, message and request id from the contract error body", async () => {
    fakeGateway({ "GET /api/teams": () => apiError(403, "FORBIDDEN", "Only owners can do that") });

    const error = await failure(apiFetch("/api/teams", { schema: ApiTeamListResponse }));

    expect(error).toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      message: "Only owners can do that",
      requestId: "req-test-0001",
      fieldErrors: {},
    });
  });

  it("exposes field errors from details", async () => {
    const fieldErrors = { name: ["Enter a team name"] };
    fakeGateway({
      "POST /api/teams": () => apiError(400, "VALIDATION_FAILED", "Check the form", fieldErrors),
    });

    const error = await failure(apiFetch("/api/teams", { method: "POST", body: { name: "" } }));

    expect(error.status).toBe(400);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.fieldErrors).toEqual(fieldErrors);
  });

  it.each([
    [404, "NOT_FOUND"],
    [422, "ASSIGNEE_NOT_MEMBER"],
    [502, "UPSTREAM_ERROR"],
  ])("keeps %i %s", async (status, code) => {
    fakeGateway({ "GET /api/me": () => apiError(status, code, "Nope") });

    const error = await failure(apiFetch("/api/me"));

    expect(error).toMatchObject({ status, code });
  });

  it.each([
    ["an HTML page", () => new Response("<html>Bad gateway</html>", { status: 502 })],
    ["an empty body", () => new Response(null, { status: 500 })],
    ["JSON in another shape", () => json(500, { oops: true })],
  ])("turns %s into a friendly ApiError", async (_label, respond) => {
    fakeGateway({ "GET /api/me": respond });

    const error = await failure(apiFetch("/api/me"));

    expect(error.status).toBeGreaterThanOrEqual(500);
    expect(error.message).toBeTruthy();
    expect(error.message).not.toMatch(/<html|unexpected|JSON|undefined|object Object/i);
    expect(error.fieldErrors).toEqual({});
  });

  it("turns a network failure into a friendly ApiError", async () => {
    fakeGateway({ "GET /api/me": networkFailure });

    const error = await failure(apiFetch("/api/me"));

    expect(error.status).toBe(0);
    expect(error.code).toBe("NETWORK_ERROR");
    expect(error.message).toBeTruthy();
    expect(error.message).not.toMatch(/failed to fetch|TypeError/i);
  });
});
