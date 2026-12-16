/** Shared fakes for the gateway tests. No test here talks to a real service. */
import { SignJWT } from "jose";
import { vi } from "vitest";
import { createLogger, createServiceClient, type Logger } from "@task-manager/shared";
import { createApp, type Upstreams } from "../src/app.js";

export const WEB = "http://localhost:3000";
export const JWT_SECRET = "test-only-jwt-secret-not-used-anywhere-else";

export type ServiceName = keyof Upstreams;

/** One request the gateway made to a fake service. */
export type UpstreamCall = {
  service: ServiceName;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
};

/** Answers a fake service call. Throw to simulate a network error or timeout. */
export type Responder = (call: UpstreamCall) => Response | Promise<Response>;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Fake services behind the real shared client, so header forwarding and status
 * handling are the production ones. A service without a responder answers 200 `{}`.
 */
export function fakeUpstreams(responders: Partial<Record<ServiceName, Responder>> = {}) {
  const calls: UpstreamCall[] = [];
  const make = (service: ServiceName) =>
    createServiceClient({
      service,
      baseUrl: `http://${service}:8080`,
      fetch: vi.fn(async (url: URL, init: RequestInit) => {
        const call: UpstreamCall = {
          service,
          method: init.method ?? "GET",
          path: url.pathname + url.search,
          headers: init.headers as Record<string, string>,
          body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
        };
        calls.push(call);
        return (responders[service] ?? (() => json(200, {})))(call);
      }) as unknown as typeof fetch,
    });
  const upstreams: Upstreams = {
    users: make("users"),
    tasks: make("tasks"),
    notify: make("notify"),
  };
  return { upstreams, calls };
}

export type TestAppOptions = Partial<Record<ServiceName, Responder>> & {
  secureCookies?: boolean;
  log?: Logger;
};

export function testApp(options: TestAppOptions = {}) {
  const { secureCookies = false, log = createLogger("gateway"), ...responders } = options;
  const { upstreams, calls } = fakeUpstreams(responders);
  const app = createApp({
    log,
    upstreams,
    webOrigin: WEB,
    jwtSecret: JWT_SECRET,
    secureCookies,
  });
  return { app, calls };
}

/** A made-up user, shaped like `UserResponse`. */
export const USER = {
  id: "3f8a1c52-9d4e-4b7a-8c21-5e6f7a8b9c0d",
  email: "ada.fictional@example.test",
  name: "Ada Fictional",
  createdAt: "2026-12-15T09:30:00.000Z",
};

/** A session JWT as the users service would issue it: HS256, `sub` = user id. */
export function signSessionToken(
  userId: string = USER.id,
  options: { secret?: string; expiresAt?: number | string } = {},
): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(options.expiresAt ?? "7d")
    .sign(new TextEncoder().encode(options.secret ?? JWT_SECRET));
}

export type ParsedCookie = {
  name: string;
  value: string;
  /** Attribute names lowercased; flags such as HttpOnly have the value "". */
  attributes: Record<string, string>;
};

/** Parses the `set-cookie` headers of a Supertest response. */
export function setCookies(res: { headers: Record<string, unknown> }): ParsedCookie[] {
  const header = res.headers["set-cookie"] as string | string[] | undefined;
  const lines = header === undefined ? [] : Array.isArray(header) ? header : [header];
  return lines.map((line) => {
    const [pair = "", ...rest] = line.split(";").map((part) => part.trim());
    const split = (s: string): [string, string] => {
      const i = s.indexOf("=");
      return i === -1 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)];
    };
    const [name, value] = split(pair);
    const attributes = Object.fromEntries(
      rest.map((part) => {
        const [key, val] = split(part);
        return [key.toLowerCase(), val];
      }),
    );
    return { name, value, attributes };
  });
}
