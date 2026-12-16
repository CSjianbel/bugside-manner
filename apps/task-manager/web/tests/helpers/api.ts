/**
 * A fake gateway: stubs global `fetch`, routes by "METHOD /path" and records
 * every call. The app must call `fetch(url, init)` with a string or URL.
 * All data is made up.
 */
import { vi } from "vitest";

export const ada = {
  id: "7d1f6f0e-2b4a-4c3e-9a51-0c6f1c2d3e4f",
  email: "ada@example.test",
  name: "Ada Fixture",
  createdAt: "2026-12-15T09:30:00.000Z",
};

export interface Call {
  method: string;
  url: URL;
  headers: Headers;
  credentials: RequestCredentials | undefined;
  body: unknown;
}

type Handler = (call: Call) => Response | Promise<Response>;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  fieldErrors?: Record<string, string[]>,
  formErrors: string[] = [],
): Response {
  return json(status, {
    error: {
      code,
      message,
      requestId: "req-test-0001",
      ...(fieldErrors ? { details: { formErrors, fieldErrors } } : {}),
    },
  });
}

/** What a browser throws when the server can't be reached. */
export function networkFailure(): never {
  throw new TypeError("Failed to fetch");
}

/** A response that stays pending until the test resolves it. */
export function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
}

/**
 * Requests every signed-in screen makes in the background (the header bell), so
 * that tests about something else need not list them. A test's own routes win.
 */
const BACKGROUND: Record<string, Handler> = {
  "GET /api/notifications": () => json(200, { items: [], unreadCount: 0 }),
};

export function fakeGateway(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const call: Call = {
      method: (init.method ?? "GET").toUpperCase(),
      url: new URL(String(input)),
      headers: new Headers(init.headers),
      credentials: init.credentials,
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
    };
    calls.push(call);
    const route = `${call.method} ${call.url.pathname}`;
    const handler = routes[route] ?? BACKGROUND[route];
    if (!handler) throw new Error(`Unexpected request: ${call.method} ${call.url.href}`);
    return handler(call);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    routes,
    callsTo: (route: string) => calls.filter((c) => `${c.method} ${c.url.pathname}` === route),
  };
}
