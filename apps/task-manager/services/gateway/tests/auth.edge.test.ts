/** Extra slice 1 edge cases found while verifying. */
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createLogger, errorHandler } from "@task-manager/shared";
import { handleRequestErrors } from "../src/request-errors.js";
import { json, setCookies, signSessionToken, testApp, USER, WEB } from "./helpers.js";

const LOGIN = { email: USER.email, password: "made-up-passphrase" };
const REGISTER = { ...LOGIN, name: USER.name };

describe("CORS on the auth routes", () => {
  it.each(["register", "login", "logout"])("preflight for %s reaches no service", async (name) => {
    const { app, calls } = testApp();
    const res = await request(app).options(`/api/auth/${name}`).set("origin", WEB);

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
    expect(calls).toHaveLength(0);
  });

  it("keeps the CORS headers on an error, so the web app can read it", async () => {
    const { app } = testApp({
      users: () => json(401, { error: { code: "INVALID_CREDENTIALS", message: "Nope" } }),
    });
    const res = await request(app).post("/api/auth/login").set("origin", WEB).send(LOGIN);

    expect(res.status).toBe(401);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB);
  });
});

describe("pass-through edge cases", () => {
  it("passes a service's 400 through, but only code, message and details", async () => {
    const error = {
      code: "VALIDATION_FAILED",
      message: "Request validation failed",
      details: { formErrors: [], fieldErrors: { name: ["Enter your name"] } },
    };
    const { app } = testApp({
      users: () => json(400, { error: { ...error, stack: "at internal.ts:1" }, debug: "x" }),
    });
    const res = await request(app).post("/api/auth/register").send(REGISTER);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { ...error, requestId: res.headers["x-request-id"] } });
  });

  it("replaces an invalid incoming request ID before calling users", async () => {
    const { app, calls } = testApp({
      users: () => json(200, { user: USER, token: "made-up-token" }),
    });
    const res = await request(app)
      .post("/api/auth/login")
      .set("x-request-id", "bad id")
      .send(LOGIN);

    expect(res.headers["x-request-id"]).not.toBe("bad id");
    expect(calls[0]?.headers["x-request-id"]).toBe(res.headers["x-request-id"]);
  });
});

const OVERSIZED = JSON.stringify({ ...LOGIN, padding: "x".repeat(101 * 1024) });

describe("requests the body parser or router rejects", () => {
  it.each([
    ["a body over 100kb", "application/json", OVERSIZED, 413],
    ["an unsupported charset", "application/json; charset=latin1", JSON.stringify(LOGIN), 415],
  ])("answers login with %s with a 4xx", async (_name, type, body, status) => {
    const { app, calls } = testApp();
    const res = await request(app).post("/api/auth/login").set("content-type", type).send(body);

    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    expect(calls).toHaveLength(0);
  });

  it.each(["gzip", "deflate", "br"])("answers a corrupt %s body with 400", async (encoding) => {
    const { app, calls } = testApp();
    const res = await request(app)
      .post("/api/auth/login")
      .set("content-type", "application/json")
      .set("content-encoding", encoding)
      .send("not compressed");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["malformed JSON", "{not json"],
    ["a body over 100kb", OVERSIZED],
  ])("still logs out with %s", async (_name, body) => {
    const { app } = testApp();
    const res = await request(app)
      .post("/api/auth/logout")
      .set("content-type", "application/json")
      .send(body);

    expect(res.status).toBe(204);
    expect(setCookies(res)[0]?.value).toBe("");
    expect(setCookies(res)[0]?.attributes["max-age"]).toBe("0");
  });

  // No gateway route has a path parameter yet, so this mounts the handlers on one.
  it("answers a malformed percent-encoded path with 400", async () => {
    const app = express();
    app.get("/things/:id", (_req, res) => void res.end());
    app.use(handleRequestErrors);
    app.use(errorHandler(createLogger("gateway")));
    const res = await request(app).get("/things/%E0%A4%A");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("logout is repeatable", () => {
  it("is 204 twice in a row, with a real token the second time too", async () => {
    const { app } = testApp();
    const cookie = `session=${await signSessionToken()}`;
    for (let i = 0; i < 2; i += 1) {
      const res = await request(app).post("/api/auth/logout").set("cookie", cookie);
      expect(res.status).toBe(204);
      expect(setCookies(res)[0]?.value).toBe("");
    }
  });
});
