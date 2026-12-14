/**
 * Slice 1: POST /api/auth/register, /login and /logout.
 * Written from docs/contracts.md sections 1-3 and the shared zod schemas.
 */
import { pino } from "pino";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ApiAuthResponse,
  LoginBody,
  RegisterBody,
  validationDetails,
  ValidationErrorDetails,
} from "@task-manager/shared";
import { json, setCookies, signSessionToken, testApp, USER, type Responder } from "./helpers.js";

const REQUEST_ID = "gw-test-request-0001";

const REGISTER = {
  email: "ada.fictional@example.test",
  name: "Ada Fictional",
  password: "made-up-passphrase",
};
const LOGIN = { email: REGISTER.email, password: REGISTER.password };

let token: string;
beforeAll(async () => {
  token = await signSessionToken();
});

/** A users service that accepts every registration and login. */
const usersOk: Responder = (call) =>
  json(call.path === "/auth/register" ? 201 : 200, { user: USER, token });

const ROUTES = [
  {
    name: "register",
    path: "/api/auth/register",
    upstream: "/auth/register",
    status: 201,
    body: REGISTER,
  },
  { name: "login", path: "/api/auth/login", upstream: "/auth/login", status: 200, body: LOGIN },
] as const;

/** The details the contract requires for an input the schema rejects. */
function expectedDetails(schema: typeof RegisterBody | typeof LoginBody, input: unknown) {
  const parsed = schema.safeParse(input);
  if (parsed.success) throw new Error("test input should be invalid");
  return validationDetails(parsed.error);
}

describe.each(ROUTES)("POST $path: success", (route) => {
  it(`is ${route.status} with exactly { user } and no token in the body`, async () => {
    const { app } = testApp({ users: usersOk });
    const res = await request(app).post(route.path).send(route.body);

    expect(res.status).toBe(route.status);
    expect(res.body).toEqual({ user: USER });
    expect(ApiAuthResponse.safeParse(res.body).success).toBe(true);
    expect(res.text).not.toContain(token);
  });

  it("sets the session cookie: HttpOnly, SameSite=Lax, Path=/, 7 days", async () => {
    const { app } = testApp({ users: usersOk });
    const res = await request(app).post(route.path).send(route.body);

    const cookies = setCookies(res);
    expect(cookies).toHaveLength(1);
    const [cookie] = cookies;
    expect(cookie?.name).toBe("session");
    expect(cookie?.value).toBe(token);
    expect(cookie?.attributes).toHaveProperty("httponly");
    expect(cookie?.attributes.samesite).toBe("Lax");
    expect(cookie?.attributes.path).toBe("/");
    expect(cookie?.attributes["max-age"]).toBe("604800");
    expect(cookie?.attributes).not.toHaveProperty("domain");
  });

  it("marks the cookie Secure only when secure cookies are on", async () => {
    const insecure = await request(testApp({ users: usersOk }).app)
      .post(route.path)
      .send(route.body);
    const secure = await request(testApp({ users: usersOk, secureCookies: true }).app)
      .post(route.path)
      .send(route.body);

    expect(setCookies(insecure)[0]?.attributes).toBeDefined();
    expect(setCookies(insecure)[0]?.attributes).not.toHaveProperty("secure");
    expect(setCookies(secure)[0]?.attributes).toHaveProperty("secure");
    expect(setCookies(secure)[0]?.attributes).toHaveProperty("httponly");
  });

  it(`calls users POST ${route.upstream} once, with the request ID`, async () => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app)
      .post(route.path)
      .set("x-request-id", REQUEST_ID)
      .send(route.body);

    expect(res.headers["x-request-id"]).toBe(REQUEST_ID);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ service: "users", method: "POST", path: route.upstream });
    expect(calls[0]?.body).toEqual(route.body);
    expect(calls[0]?.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it("never forwards the browser's x-user-id", async () => {
    const { app, calls } = testApp({ users: usersOk });
    await request(app).post(route.path).set("x-user-id", "someone-else").send(route.body);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers["x-user-id"]).toBeUndefined();
  });

  it("needs no session: a stale or forged cookie does not block it", async () => {
    const { app } = testApp({ users: usersOk });
    const res = await request(app)
      .post(route.path)
      .set("cookie", "session=not-a-jwt")
      .send(route.body);

    expect(res.status).toBe(route.status);
    expect(setCookies(res)[0]?.value).toBe(token);
  });

  it("drops extra top-level fields from the users response", async () => {
    const { app } = testApp({
      users: () => json(200, { user: USER, token, passwordHash: "$2b$10$fake-hash" }),
    });
    const res = await request(app).post(route.path).send(route.body);

    expect(res.status).toBe(route.status);
    expect(res.body).toEqual({ user: USER });
    expect(res.text).not.toContain("fake-hash");
  });
});

describe("forwards the parsed body, not the raw one", () => {
  it("register: trims and lowercases the email, trims the name, strips unknown keys", async () => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app).post("/api/auth/register").send({
      email: "  Ada.Fictional@Example.TEST ",
      name: "  Ada Fictional  ",
      password: "  spaces are kept  ",
      role: "admin",
      id: "chosen-by-the-browser",
    });

    expect(res.status).toBe(201);
    expect(calls[0]?.body).toEqual({
      email: "ada.fictional@example.test",
      name: "Ada Fictional",
      password: "  spaces are kept  ",
    });
  });

  it("login: trims and lowercases the email, strips unknown keys", async () => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: " ADA.FICTIONAL@example.test ", password: "x", remember: true });

    expect(res.status).toBe(200);
    expect(calls[0]?.body).toEqual({ email: "ada.fictional@example.test", password: "x" });
  });

  it.each([
    ["exactly 8 characters", "a".repeat(8)],
    ["exactly 72 bytes", "a".repeat(72)],
  ])("register accepts a password of %s", async (_label, password) => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app)
      .post("/api/auth/register")
      .send({ ...REGISTER, password });

    expect(res.status).toBe(201);
    expect(calls[0]?.body).toMatchObject({ password });
  });
});

const INVALID: [string, "register" | "login", Record<string, unknown> | unknown[]][] = [
  ["empty object", "register", {}],
  ["missing email", "register", { name: REGISTER.name, password: REGISTER.password }],
  ["malformed email", "register", { ...REGISTER, email: "not-an-email" }],
  [
    "email over 255 characters",
    "register",
    { ...REGISTER, email: `${"a".repeat(250)}@example.test` },
  ],
  ["blank name", "register", { ...REGISTER, name: "   " }],
  ["name over 100 characters", "register", { ...REGISTER, name: "n".repeat(101) }],
  ["password under 8 characters", "register", { ...REGISTER, password: "short12" }],
  ["password over 72 bytes", "register", { ...REGISTER, password: "é".repeat(37) }],
  ["non-string fields", "register", { email: 1, name: ["x"], password: { a: 1 } }],
  ["JSON array body", "register", [REGISTER]],
  ["empty object", "login", {}],
  ["malformed email", "login", { ...LOGIN, email: "not-an-email" }],
  ["empty password", "login", { ...LOGIN, password: "" }],
  ["password over 1000 characters", "login", { ...LOGIN, password: "p".repeat(1001) }],
  ["non-string password", "login", { ...LOGIN, password: 12345678 }],
];

describe("edge validation", () => {
  it.each(INVALID)("400 for %s on %s, without calling users", async (_label, route, body) => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app)
      .post(`/api/auth/${route}`)
      .set("x-request-id", REQUEST_ID)
      .send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details).toEqual(
      expectedDetails(route === "register" ? RegisterBody : LoginBody, body),
    );
    expect(setCookies(res)).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  describe.each(ROUTES)("$name without a usable JSON body", (route) => {
    it.each([
      ["no body", undefined, undefined],
      ["text/plain", "text/plain", JSON.stringify(route.body)],
      [
        "form encoded",
        "application/x-www-form-urlencoded",
        new URLSearchParams(route.body).toString(),
      ],
    ])("400 VALIDATION_FAILED for %s", async (_label, contentType, body) => {
      const { app, calls } = testApp({ users: usersOk });
      let req = request(app).post(route.path);
      if (contentType) req = req.set("content-type", contentType);
      const res = await req.send(body);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
      expect(ValidationErrorDetails.safeParse(res.body.error.details).success).toBe(true);
      expect(setCookies(res)).toEqual([]);
      expect(calls).toHaveLength(0);
    });

    it("400 INVALID_JSON for a body that is not JSON", async () => {
      const { app, calls } = testApp({ users: usersOk });
      const res = await request(app)
        .post(route.path)
        .set("content-type", "application/json")
        .send('{"email": ');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_JSON");
      expect(calls).toHaveLength(0);
    });
  });
});

describe("upstream 4xx pass-through", () => {
  const CONFLICT = {
    code: "CONFLICT",
    message: "An account with this email already exists",
    details: {
      formErrors: [],
      fieldErrors: { email: ["An account with this email already exists"] },
    },
  };
  const BAD_LOGIN = { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect" };

  it.each([
    ["register", 409, REGISTER, CONFLICT],
    ["login", 401, LOGIN, BAD_LOGIN],
  ])("%s: passes %i through with the gateway's request ID", async (route, status, body, error) => {
    const { app } = testApp({
      users: () => json(status, { error: { ...error, requestId: "users-internal-id-99" } }),
    });
    const res = await request(app)
      .post(`/api/auth/${route}`)
      .set("x-request-id", REQUEST_ID)
      .send(body);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { ...error, requestId: REQUEST_ID } });
    expect(setCookies(res)).toEqual([]);
  });

  it.each([
    ["an HTML page", () => new Response("<h1>Not Found</h1>", { status: 404 })],
    ["an empty body", () => new Response(null, { status: 401 })],
    ["a body without error", () => json(400, { message: "nope" })],
    ["a string error", () => json(400, { error: "nope" })],
    ["no code", () => json(409, { error: { message: "nope" } })],
    ["no message", () => json(409, { error: { code: "CONFLICT" } })],
    ["JSON null", () => json(403, null)],
  ])("502 UPSTREAM_ERROR for a 4xx with %s", async (_label, respond) => {
    const { app } = testApp({ users: respond });
    const res = await request(app).post("/api/auth/login").send(LOGIN);

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.text).not.toContain("nope");
    expect(setCookies(res)).toEqual([]);
  });
});

describe.each(ROUTES)("$name: upstream failures are 502 UPSTREAM_ERROR", (route) => {
  const failures: [string, Responder][] = [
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
  ];

  it.each(failures)("when %s", async (_label, respond) => {
    const { app } = testApp({ users: respond });
    const res = await request(app)
      .post(route.path)
      .set("x-request-id", REQUEST_ID)
      .send(route.body);

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.text).not.toContain("secret internal detail");
    expect(setCookies(res)).toEqual([]);
  });
});

describe.each(ROUTES)("$name: a 2xx that breaks the contract", (route) => {
  const bad: [string, () => Response][] = [
    ["no token", () => json(200, { user: USER })],
    ["an empty token", () => json(200, { user: USER, token: "" })],
    ["no user", () => json(200, { token: "leaked-token" })],
    [
      "a passwordHash on the user",
      () =>
        json(200, { user: { ...USER, passwordHash: "$2b$10$fake-hash" }, token: "leaked-token" }),
    ],
    [
      "a user id that is not a UUID",
      () => json(200, { user: { ...USER, id: "7" }, token: "leaked-token" }),
    ],
    ["a body that is not JSON", () => new Response("leaked-token", { status: 200 })],
    ["an empty body", () => new Response(null, { status: 200 })],
  ];

  it.each(bad)("502 UPSTREAM_ERROR and no cookie for %s", async (_label, respond) => {
    const { app } = testApp({ users: respond });
    const res = await request(app).post(route.path).send(route.body);

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(setCookies(res)).toEqual([]);
    expect(res.text).not.toContain("passwordHash");
    expect(res.text).not.toContain("fake-hash");
    expect(res.text).not.toContain("leaked-token");
  });
});

describe("logs", () => {
  function capturingLog() {
    const lines: string[] = [];
    const log = pino({ level: "trace" }, { write: (line: string) => void lines.push(line) });
    return { log, output: () => lines.join("") };
  }

  it.each(ROUTES)("$name never logs the password or the token", async (route) => {
    const { log, output } = capturingLog();
    const { app } = testApp({ users: usersOk, log });
    const res = await request(app).post(route.path).send(route.body);

    expect(res.status).toBe(route.status);
    expect(output()).toContain(route.path);
    expect(output()).not.toContain(route.body.password);
    expect(output()).not.toContain(token);
  });

  it("does not log the token or hash from a response that breaks the contract", async () => {
    const { log, output } = capturingLog();
    const { app } = testApp({
      log,
      users: () =>
        json(200, { user: { ...USER, passwordHash: "$2b$10$fake-hash" }, token: "leaked-token" }),
    });
    const res = await request(app).post("/api/auth/login").send(LOGIN);

    expect(res.status).toBe(502);
    expect(output()).not.toContain("leaked-token");
    expect(output()).not.toContain("fake-hash");
    expect(output()).not.toContain(LOGIN.password);
  });
});

describe("POST /api/auth/logout", () => {
  function expectCleared(res: Parameters<typeof setCookies>[0], secure: boolean) {
    const cookies = setCookies(res);
    expect(cookies).toHaveLength(1);
    const [cookie] = cookies;
    expect(cookie?.name).toBe("session");
    expect(cookie?.value).toBe("");
    const expired =
      cookie?.attributes["max-age"] === "0" ||
      Date.parse(cookie?.attributes.expires ?? "") < Date.now();
    expect(expired).toBe(true);
    expect(cookie?.attributes.path).toBe("/");
    expect(cookie?.attributes).toHaveProperty("httponly");
    expect(cookie?.attributes.samesite).toBe("Lax");
    expect("secure" in (cookie?.attributes ?? {})).toBe(secure);
  }

  it.each([false, true])("is an empty 204 that clears the cookie (secure=%s)", async (secure) => {
    const { app, calls } = testApp({ secureCookies: secure });
    const res = await request(app).post("/api/auth/logout").set("cookie", `session=${token}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expectCleared(res, secure);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["no cookie", async () => undefined],
    ["a garbage cookie", async () => "session=not-a-jwt"],
    [
      "an expired cookie",
      async () => `session=${await signSessionToken(USER.id, { expiresAt: 1_000_000 })}`,
    ],
  ])("needs no session: 204 with %s", async (_label, makeCookie) => {
    const { app, calls } = testApp();
    const cookie = await makeCookie();
    let req = request(app).post("/api/auth/logout");
    if (cookie) req = req.set("cookie", cookie);
    const res = await req;

    expect(res.status).toBe(204);
    expectCleared(res, false);
    expect(calls).toHaveLength(0);
  });
});

describe("only the written routes exist", () => {
  it.each([
    ["get", "/api/auth/login"],
    ["get", "/api/auth/logout"],
    ["post", "/api/auth/refresh"],
    ["post", "/auth/login"],
  ] as const)("%s %s is 404 and reaches no service", async (method, path) => {
    const { app, calls } = testApp({ users: usersOk });
    const res = await request(app)[method](path);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(calls).toHaveLength(0);
  });
});
