/** Slice 2 edge cases found in verification: session auth and GET /api/me. */
import { SignJWT } from "jose";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  json,
  JWT_SECRET,
  setCookies,
  signSessionToken,
  testApp,
  USER,
  WEB,
  type Responder,
} from "./helpers.js";

const key = new TextEncoder().encode(JWT_SECRET);
const now = () => Math.floor(Date.now() / 1000);

describe("GET /api/me: a 404 that does not say the user is gone", () => {
  const cases: [string, Responder][] = [
    ["has no body", () => new Response(null, { status: 404 })],
    ["is an HTML page", () => new Response("<h1>Not Found</h1>", { status: 404 })],
  ];

  it.each(cases)("is 502 and keeps the session when the 404 %s", async (_label, respond) => {
    const { app } = testApp({ users: respond });
    const res = await request(app)
      .get("/api/me")
      .set("cookie", `session=${await signSessionToken()}`);

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(setCookies(res)).toEqual([]);
  });
});

describe("GET /api/me: more unusable cookies", () => {
  const cases: [string, () => Promise<string>][] = [
    [
      "a token that is not valid yet",
      () =>
        new SignJWT({ sub: USER.id, nbf: now() + 600, exp: now() + 1200 })
          .setProtectedHeader({ alg: "HS256" })
          .sign(key),
    ],
    [
      "a token with an unknown critical header",
      async () => {
        const [, payload, signature] = (await signSessionToken()).split(".");
        const header = Buffer.from(
          JSON.stringify({ alg: "HS256", crit: ["made-up"], "made-up": true }),
        ).toString("base64url");
        return `${header}.${payload}.${signature}`;
      },
    ],
    ["broken percent-encoding", async () => "%E0%A4%A"],
  ];

  it.each(cases)("401 for %s", async (_label, makeValue) => {
    const { app, calls } = testApp();
    const res = await request(app)
      .get("/api/me")
      .set("cookie", `session=${await makeValue()}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(calls).toHaveLength(0);
  });
});

describe("the session check stays on session routes", () => {
  it("does not affect health, unknown routes or logout", async () => {
    const { app } = testApp();
    const bad = "session=not-a-jwt";

    expect((await request(app).get("/health").set("cookie", bad)).status).toBe(200);
    expect((await request(app).get("/no-such-route").set("cookie", bad)).status).toBe(404);
    expect((await request(app).post("/api/me").set("cookie", bad)).status).toBe(404);
    expect((await request(app).post("/api/auth/logout").set("cookie", bad)).status).toBe(204);
  });

  it("answers a preflight without a cookie, and a 401 carries the CORS headers", async () => {
    const { app } = testApp();
    const preflight = await request(app).options("/api/me").set("origin", WEB);
    const refused = await request(app).get("/api/me").set("origin", WEB);

    expect(preflight.status).toBe(204);
    expect(refused.status).toBe(401);
    for (const res of [preflight, refused]) {
      expect(res.headers["access-control-allow-origin"]).toBe(WEB);
      expect(res.headers["access-control-allow-credentials"]).toBe("true");
    }
  });
});

describe("login then /api/me", () => {
  it("accepts the cookie that login set", async () => {
    const token = await signSessionToken();
    const { app } = testApp({
      users: (call) =>
        call.path === "/auth/login" ? json(200, { user: USER, token }) : json(200, USER),
    });
    const agent = request.agent(app);

    const login = await agent
      .post("/api/auth/login")
      .send({ email: USER.email, password: "made-up-password" });
    const me = await agent.get("/api/me");

    expect(login.status).toBe(200);
    expect(me.status).toBe(200);
    expect(me.body).toEqual(USER);
  });
});
