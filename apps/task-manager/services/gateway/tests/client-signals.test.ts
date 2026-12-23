// What the request log says about the browser: docs/contracts.md section 1.
import { pino } from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { json, signSessionToken, testApp, USER, WEB } from "./helpers.js";

const FIREFOX =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0";

/** The gateway with its log lines kept in memory. */
function loggedApp(options: Parameters<typeof testApp>[0] = {}) {
  const raw: string[] = [];
  const log = pino({ level: "trace" }, { write: (line: string) => void raw.push(line) });
  const { app, calls } = testApp({ ...options, log });
  return {
    app,
    calls,
    text: () => raw.join(""),
    requestLines: () =>
      raw
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.msg === "request"),
  };
}

describe("client signals in the request log", () => {
  it("logs the app version and the browser's user agent", async () => {
    const { app, requestLines } = loggedApp();

    await request(app)
      .get("/health")
      .set("user-agent", FIREFOX)
      .set("x-app-version", "1.4.2")
      .expect(200);

    expect(requestLines()).toEqual([
      expect.objectContaining({ path: "/health", appVersion: "1.4.2", userAgent: FIREFOX }),
    ]);
  });

  it("logs them for a refused request too", async () => {
    const { app, requestLines } = loggedApp();

    await request(app)
      .get("/api/me")
      .set("user-agent", FIREFOX)
      .set("x-app-version", "1.4.2")
      .expect(401);

    expect(requestLines()).toEqual([
      expect.objectContaining({ status: 401, appVersion: "1.4.2", userAgent: FIREFOX }),
    ]);
  });

  it("answers normally and leaves out what the client didn't send", async () => {
    const { app, requestLines } = loggedApp();

    await request(app).get("/health").unset("user-agent").expect(200);

    const [line] = requestLines();
    expect(line).toMatchObject({ path: "/health", status: 200 });
    expect(line).not.toHaveProperty("appVersion");
    expect(line).not.toHaveProperty("userAgent");
  });

  it("cuts long values", async () => {
    const { app, requestLines } = loggedApp();

    await request(app)
      .get("/health")
      .set("user-agent", "a".repeat(5000))
      .set("x-app-version", "9".repeat(5000))
      .expect(200);

    expect(requestLines()).toEqual([
      expect.objectContaining({ appVersion: "9".repeat(64), userAgent: "a".repeat(256) }),
    ]);
  });

  it.each([
    ["empty", ""],
    ["log-like text", '1.0"} {"level":"error","msg":"fake"}'],
    ["non-ASCII", "v\u00e9rsion"],
  ])("answers normally when both values are odd: %s", async (_label, value) => {
    const { app, requestLines } = loggedApp();

    await request(app)
      .get("/health")
      .set("user-agent", value)
      .set("x-app-version", value)
      .expect(200);

    // Still exactly one valid JSON line, so a value can't fake another one.
    expect(requestLines()).toHaveLength(1);
  });

  it("never logs an email, password or cookie", async () => {
    const { app, text } = loggedApp({
      users: () => json(401, { error: { code: "INVALID_CREDENTIALS", message: "No" } }),
    });
    const token = await signSessionToken(USER.id);

    await request(app)
      .post("/api/auth/login")
      .set("cookie", `session=${token}`)
      .set("user-agent", `Mail/1.0 (+${USER.email})`)
      .set("x-app-version", USER.email)
      .send({ email: USER.email, password: "correct-horse-battery" })
      .expect(401);

    expect(text()).toContain("Mail/1.0");
    for (const secret of ["example.test", "ada.fictional", "correct-horse-battery", token]) {
      expect(text()).not.toContain(secret);
    }
  });

  it("hides an email that sits across the length limit", async () => {
    const { app, text } = loggedApp();

    await request(app)
      .get("/health")
      .set("user-agent", `${"a".repeat(241)} ${USER.email}`)
      .set("x-app-version", `${"9".repeat(49)} ${USER.email}`)
      .expect(200);

    expect(text()).not.toContain("ada.fictional");
  });
});

describe("CORS", () => {
  it("lets the web app send its version", async () => {
    const { app } = loggedApp();

    const res = await request(app).options("/api/me").set("origin", WEB).expect(204);

    expect(res.headers["access-control-allow-headers"]).toContain("x-app-version");
  });

  // The version header makes every request need a preflight, reads included.
  it("lets the browser reuse a preflight for 10 minutes", async () => {
    const { app } = loggedApp();

    const res = await request(app).options("/api/me").set("origin", WEB).expect(204);

    expect(res.headers["access-control-max-age"]).toBe("600");
  });
});
