/**
 * Slice 2: session auth middleware and GET /api/me.
 * Written from docs/contracts.md sections 1-3 and build-swarm/teams/gateway.md.
 * /api/me is the only session route so far, so the middleware is tested through it.
 */
import { pino } from "pino";
import { SignJWT, type JWTPayload } from "jose";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiMeResponse, createLogger } from "@task-manager/shared";
import {
  json,
  JWT_SECRET,
  setCookies,
  signSessionToken,
  testApp,
  USER,
  type Responder,
} from "./helpers.js";

const REQUEST_ID = "gw-test-request-0002";

const OTHER = {
  id: "b7d2e9a4-1c6f-4e3b-9a58-0d4c2f7e6b13",
  email: "grace.fictional@example.test",
  name: "Grace Fictional",
  createdAt: "2026-12-14T08:00:00.000Z",
};

/** A users service that knows the given people. */
function usersKnowing(...people: (typeof USER)[]): Responder {
  return (call) => {
    const person = people.find((p) => call.path === `/users/${p.id}`);
    return person
      ? json(200, person)
      : json(404, { error: { code: "NOT_FOUND", message: "User not found" } });
  };
}

const now = () => Math.floor(Date.now() / 1000);
const key = (secret = JWT_SECRET) => new TextEncoder().encode(secret);

/** Signs exactly these claims, so a test can leave out or corrupt any of them. */
function sign(claims: Record<string, unknown>, alg = "HS256"): Promise<string> {
  return new SignJWT(claims as JWTPayload).setProtectedHeader({ alg }).sign(key());
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

async function sessionCookie(userId: string = USER.id): Promise<string> {
  return `session=${await signSessionToken(userId)}`;
}

/** The real service logger (so the request context is mixed in), writing to memory. */
function capturingLog() {
  const raw: string[] = [];
  const log = createLogger("gateway");
  log.level = "trace";
  (log as unknown as Record<symbol, unknown>)[pino.symbols.streamSym] = {
    write: (line: string) => void raw.push(line),
  };
  return {
    log,
    output: () => raw.join(""),
    lines: () => raw.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

// Guards the log tests below: if the capture broke, "no token in the output"
// would pass on empty output.
it("the test logger captures lines with the request context", async () => {
  const { log, lines } = capturingLog();
  const { app } = testApp({ log });
  await request(app).get("/no-such-route").set("x-request-id", REQUEST_ID);

  expect(lines()).toContainEqual(
    expect.objectContaining({ msg: "request", level: "warn", requestId: REQUEST_ID }),
  );
});

describe("GET /api/me: success", () => {
  it("is 200 with the signed-in user", async () => {
    const { app } = testApp({ users: usersKnowing(USER) });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie());

    expect(res.status).toBe(200);
    expect(res.body).toEqual(USER);
    expect(ApiMeResponse.safeParse(res.body).success).toBe(true);
    expect(setCookies(res)).toEqual([]);
  });

  it("calls users GET /users/:sub once, with x-user-id and the request ID", async () => {
    const { app, calls } = testApp({ users: usersKnowing(USER) });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie())
      .set("x-request-id", REQUEST_ID);

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toBe(REQUEST_ID);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ service: "users", method: "GET", path: `/users/${USER.id}` });
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
    expect(calls[0]?.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it("forwards a generated request ID when the browser sends none", async () => {
    const { app, calls } = testApp({ users: usersKnowing(USER) });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie());

    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toEqual(expect.any(String));
    expect(calls[0]?.headers["x-request-id"]).toBe(res.headers["x-request-id"]);
  });

  it("does not forward the session token to the users service", async () => {
    const { app, calls } = testApp({ users: usersKnowing(USER) });
    const token = await signSessionToken();
    await request(app).get("/api/me").set("cookie", `session=${token}`);

    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0])).not.toContain(token);
  });

  it("ignores a browser-sent x-user-id: the identity is the token's sub", async () => {
    const { app, calls } = testApp({ users: usersKnowing(USER, OTHER) });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie(USER.id))
      .set("x-user-id", OTHER.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(USER);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toBe(`/users/${USER.id}`);
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
  });

  it("ignores a user id in the query string", async () => {
    const { app, calls } = testApp({ users: usersKnowing(USER, OTHER) });
    const res = await request(app)
      .get(`/api/me?id=${OTHER.id}&userId=${OTHER.id}`)
      .set("cookie", await sessionCookie(USER.id));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(USER);
    expect(calls.map((c) => c.path)).toEqual([`/users/${USER.id}`]);
  });

  it("finds the session cookie among other cookies", async () => {
    const { app } = testApp({ users: usersKnowing(USER) });
    const token = await signSessionToken();
    const res = await request(app)
      .get("/api/me")
      .set("cookie", `theme=dark; session=${token}; other=1`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(USER);
  });

  it("keeps concurrent requests from different users apart", async () => {
    const people = Array.from({ length: 10 }, (_, i) => ({
      ...USER,
      id: `3f8a1c52-9d4e-4b7a-8c21-5e6f7a8b9c${String(i).padStart(2, "0")}`,
      email: `person${i}.fictional@example.test`,
      name: `Fictional Person ${i}`,
    }));
    const answer = usersKnowing(...people);
    // Hold every call until all have arrived, then answer in reverse order, so
    // the requests are certainly in flight together.
    const waiting: (() => void)[] = [];
    const { app, calls } = testApp({
      users: async (call) => {
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (waiting.length === people.length) [...waiting].reverse().forEach((go) => go());
        });
        return answer(call);
      },
    });

    const responses = await Promise.all(
      people.map(async (p, i) =>
        request(app)
          .get("/api/me")
          .set("cookie", await sessionCookie(p.id))
          .set("x-request-id", `gw-concurrent-${i}`),
      ),
    );

    responses.forEach((res, i) => {
      expect(res.status).toBe(200);
      expect(res.body).toEqual(people[i]);
    });
    expect(calls).toHaveLength(people.length);
    people.forEach((p, i) => {
      const call = calls.find((c) => c.headers["x-request-id"] === `gw-concurrent-${i}`);
      expect(call?.path).toBe(`/users/${p.id}`);
      expect(call?.headers["x-user-id"]).toBe(p.id);
    });
  });
});

/** Every way of not having a valid session. Each returns the request headers to send. */
const NO_SESSION: [string, () => Promise<Record<string, string>>][] = [
  ["no cookie", async () => ({})],
  ["only a browser-sent x-user-id", async () => ({ "x-user-id": USER.id })],
  [
    "a Bearer header and no cookie",
    async () => ({ authorization: `Bearer ${await signSessionToken()}` }),
  ],
  [
    "a valid token under another cookie name",
    async () => ({ cookie: `token=${await signSessionToken()}` }),
  ],
  ["an empty cookie", async () => ({ cookie: "session=" })],
  ["a cookie that is not a JWT", async () => ({ cookie: "session=not-a-jwt" })],
  ["a JSON cookie (j: prefix)", async () => ({ cookie: "session=j%3A%7B%22sub%22%3A1%7D" })],
  [
    "an expired token",
    async () => ({
      cookie: `session=${await signSessionToken(USER.id, { expiresAt: now() - 60 })}`,
    }),
  ],
  [
    "a token signed with another secret",
    async () => ({
      cookie: `session=${await signSessionToken(USER.id, { secret: "some-other-made-up-secret-value-123456" })}`,
    }),
  ],
  [
    "an HS384 token with the right secret",
    async () => ({ cookie: `session=${await sign({ sub: USER.id, exp: now() + 600 }, "HS384")}` }),
  ],
  [
    "an HS512 token with the right secret",
    async () => ({ cookie: `session=${await sign({ sub: USER.id, exp: now() + 600 }, "HS512")}` }),
  ],
  [
    "an unsigned alg:none token",
    async () => ({
      cookie: `session=${b64({ alg: "none" })}.${b64({ sub: USER.id, exp: now() + 600 })}.`,
    }),
  ],
  [
    "a payload swapped under a valid signature",
    async () => {
      const [header, , signature] = (await signSessionToken(USER.id)).split(".");
      const payload = b64({ sub: OTHER.id, exp: now() + 600 });
      return { cookie: `session=${header}.${payload}.${signature}` };
    },
  ],
  [
    "an altered signature",
    async () => {
      const token = await signSessionToken();
      const i = token.lastIndexOf(".") + 5;
      const swapped = token[i] === "A" ? "B" : "A";
      return { cookie: `session=${token.slice(0, i)}${swapped}${token.slice(i + 1)}` };
    },
  ],
  ["no exp", async () => ({ cookie: `session=${await sign({ sub: USER.id })}` })],
  [
    "an exp that is not a number",
    async () => ({ cookie: `session=${await sign({ sub: USER.id, exp: "never" })}` }),
  ],
  ["no sub", async () => ({ cookie: `session=${await sign({ exp: now() + 600 })}` })],
  ...(
    [
      ["an empty sub", ""],
      ["a sub that is not a UUID", "7"],
      ["a sub with a path after the UUID", `${USER.id}/../../teams`],
      ["a numeric sub", 42],
      ["an array sub", [USER.id]],
    ] as const
  ).map(([label, sub]): [string, () => Promise<Record<string, string>>] => [
    label,
    async () => ({ cookie: `session=${await sign({ sub, exp: now() + 600 })}` }),
  ]),
];

describe("GET /api/me without a valid session", () => {
  it.each(NO_SESSION)("401 UNAUTHENTICATED for %s", async (_label, makeHeaders) => {
    const { app, calls } = testApp({ users: usersKnowing(USER, OTHER) });
    const res = await request(app)
      .get("/api/me")
      .set("x-request-id", REQUEST_ID)
      .set(await makeHeaders());

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: "UNAUTHENTICATED",
        message: expect.any(String),
        requestId: REQUEST_ID,
      },
    });
    expect(calls).toHaveLength(0);
  });

  it.each(NO_SESSION)("logs a warning without the token for %s", async (_label, makeHeaders) => {
    const { log, output, lines } = capturingLog();
    const { app } = testApp({ log, users: usersKnowing(USER, OTHER) });
    const headers = await makeHeaders();
    const res = await request(app).get("/api/me").set("x-request-id", REQUEST_ID).set(headers);

    expect(res.status).toBe(401);
    // Besides the per-request line, which every 4xx already gets.
    const warnings = lines().filter((l) => l.level === "warn" && l.msg !== "request");
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]?.requestId).toBe(REQUEST_ID);

    const sent = headers.cookie?.split("=")[1] ?? headers.authorization?.split(" ")[1] ?? "";
    for (const part of sent.split(".").filter((p) => p.length > 10)) {
      expect(output()).not.toContain(part);
    }
    expect(output()).not.toContain(JWT_SECRET);
    // Nobody was authenticated, so no line may claim a user.
    expect(lines().filter((l) => "userId" in l)).toEqual([]);
  });
});

describe("GET /api/me: the request log line", () => {
  const requestLines = (lines: Record<string, unknown>[]) =>
    lines.filter((l) => l.msg === "request");

  it("carries the session's userId, not the browser's x-user-id, and no token", async () => {
    const { log, output, lines } = capturingLog();
    const { app } = testApp({ log, users: usersKnowing(USER) });
    const token = await signSessionToken();
    const res = await request(app)
      .get("/api/me")
      .set("cookie", `session=${token}`)
      .set("x-user-id", OTHER.id)
      .set("x-request-id", REQUEST_ID);

    expect(res.status).toBe(200);
    expect(requestLines(lines())).toHaveLength(1);
    expect(requestLines(lines())[0]).toMatchObject({
      requestId: REQUEST_ID,
      userId: USER.id,
      path: "/api/me",
      status: 200,
    });
    expect(output()).not.toContain(token);
  });
});

describe("GET /api/me: the user no longer exists", () => {
  it.each([false, true])(
    "is 401 UNAUTHENTICATED and clears the cookie (secure=%s)",
    async (secure) => {
      const { app, calls } = testApp({ users: usersKnowing(), secureCookies: secure });
      const res = await request(app)
        .get("/api/me")
        .set("cookie", await sessionCookie())
        .set("x-request-id", REQUEST_ID);

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
      expect(res.body.error.requestId).toBe(REQUEST_ID);
      expect(calls).toHaveLength(1);

      const cookies = setCookies(res);
      expect(cookies).toHaveLength(1);
      const [cookie] = cookies;
      expect(cookie?.name).toBe("session");
      expect(cookie?.value).toBe("");
      expect(cookie?.attributes["max-age"]).toBe("0");
      expect(cookie?.attributes.path).toBe("/");
      expect(cookie?.attributes).toHaveProperty("httponly");
      expect(cookie?.attributes.samesite).toBe("Lax");
      expect("secure" in (cookie?.attributes ?? {})).toBe(secure);
    },
  );
});

describe("GET /api/me: other upstream answers", () => {
  it.each([
    [400, "VALIDATION_FAILED"],
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [409, "CONFLICT"],
  ])("passes a %i %s through", async (status, code) => {
    const error = { code, message: "Made-up upstream message" };
    const { app } = testApp({
      users: () => json(status, { error: { ...error, requestId: "users-internal-id-99" } }),
    });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie())
      .set("x-request-id", REQUEST_ID);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { ...error, requestId: REQUEST_ID } });
    expect(setCookies(res)).toEqual([]);
  });

  const broken: [string, Responder][] = [
    [
      "users answers 500",
      () => json(500, { error: { code: "INTERNAL", message: "secret internal detail" } }),
    ],
    ["users answers 503", () => new Response("secret internal detail", { status: 503 })],
    [
      "the connection fails",
      () => {
        throw new TypeError("fetch failed: secret internal detail");
      },
    ],
    [
      "the call times out",
      () => {
        throw new DOMException("secret internal detail", "TimeoutError");
      },
    ],
    [
      "the 200 has a passwordHash",
      () => json(200, { ...USER, passwordHash: "$2b$10$secret internal detail" }),
    ],
    ["the 200 has an unknown key", () => json(200, { ...USER, note: "secret internal detail" })],
    ["the 200 lacks a name", () => json(200, { ...USER, name: undefined })],
    ["the 200 has a non-UUID id", () => json(200, { ...USER, id: "secret internal detail" })],
    ["the 200 has a bad timestamp", () => json(200, { ...USER, createdAt: "yesterday" })],
    ["the 200 wraps the user", () => json(200, { user: USER })],
    ["the 200 is not JSON", () => new Response("secret internal detail", { status: 200 })],
    ["the 200 is empty", () => new Response(null, { status: 200 })],
  ];

  it.each(broken)("502 UPSTREAM_ERROR, leaking nothing, when %s", async (_label, respond) => {
    const { log, output } = capturingLog();
    const { app } = testApp({ log, users: respond });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", await sessionCookie())
      .set("x-request-id", REQUEST_ID);

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.text).not.toContain("secret internal detail");
    expect(res.text).not.toContain("passwordHash");
    expect(res.text).not.toContain(USER.email);
    // The session is still good: an outage must not sign the user out.
    expect(setCookies(res)).toEqual([]);
    expect(output()).not.toContain("$2b$10$");
  });
});
