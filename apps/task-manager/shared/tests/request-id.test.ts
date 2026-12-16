import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import {
  createLogger,
  createServiceClient,
  errorHandler,
  getContext,
  HttpError,
  notFoundHandler,
  requestContext,
} from "../src/index.js";

const log = createLogger("test");

function appWith(trustUserIdHeader: boolean) {
  const app = express();
  app.use(requestContext(log, { trustUserIdHeader }));
  app.get("/ctx", (_req, res) => {
    res.json(getContext());
  });
  app.get("/boom", () => {
    throw new HttpError(409, "CONFLICT", "already exists");
  });
  app.get("/crash", () => {
    throw new Error("secret internals");
  });
  app.use(notFoundHandler);
  app.use(errorHandler(log));
  return app;
}

describe("requestContext middleware", () => {
  it("generates a request ID when none is sent and echoes it", async () => {
    const res = await request(appWith(true)).get("/ctx");
    expect(res.status).toBe(200);
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.requestId).toBe(res.headers["x-request-id"]);
  });

  it("keeps a valid incoming request ID", async () => {
    const res = await request(appWith(true)).get("/ctx").set("x-request-id", "abc12345-test");
    expect(res.body.requestId).toBe("abc12345-test");
  });

  it("replaces an invalid incoming request ID", async () => {
    const bad = "bad id; <script>"; // legal in HTTP, but not a safe ID to put in logs
    const res = await request(appWith(true)).get("/ctx").set("x-request-id", bad);
    expect(res.body.requestId).not.toBe(bad);
    expect(res.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reads x-user-id only when trusted", async () => {
    const trusted = await request(appWith(true)).get("/ctx").set("x-user-id", "user-1");
    const untrusted = await request(appWith(false)).get("/ctx").set("x-user-id", "user-1");
    expect(trusted.body.userId).toBe("user-1");
    expect(untrusted.body.userId).toBeUndefined();
  });
});

describe("errorHandler", () => {
  it("returns the standard error body for HttpError", async () => {
    const res = await request(appWith(true)).get("/boom").set("x-request-id", "req-12345678");
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: "CONFLICT", message: "already exists", requestId: "req-12345678" },
    });
  });

  it("hides internal error messages", async () => {
    const res = await request(appWith(true)).get("/crash");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
    expect(JSON.stringify(res.body)).not.toContain("secret internals");
  });

  it("returns 404 for unknown routes", async () => {
    const res = await request(appWith(true)).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("createServiceClient", () => {
  it("forwards the request ID and user ID from the context", async () => {
    const fakeFetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const client = createServiceClient({
      service: "users",
      baseUrl: "http://users:8080",
      fetch: fakeFetch as unknown as typeof fetch,
    });

    const app = express();
    app.use(requestContext(log, { trustUserIdHeader: true }));
    app.get("/call", async (_req, res) => {
      res.json(await client.get("/users/1"));
    });

    await request(app).get("/call").set("x-request-id", "trace-abcdef12").set("x-user-id", "u-9");

    expect(fakeFetch).toHaveBeenCalledTimes(1);
    const [url, init] = fakeFetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("http://users:8080/users/1");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-request-id"]).toBe("trace-abcdef12");
    expect(headers["x-user-id"]).toBe("u-9");
  });

  it("turns a non-2xx response into a 502 UPSTREAM_ERROR", async () => {
    const fakeFetch = vi.fn(async () => new Response("{}", { status: 500 }));
    const client = createServiceClient({
      service: "users",
      baseUrl: "http://users:8080",
      fetch: fakeFetch as unknown as typeof fetch,
    });
    const app = express();
    app.use(requestContext(log, { trustUserIdHeader: true }));
    app.get("/call", async () => {
      await client.get("/users/1");
    });
    app.use(errorHandler(log));

    const res = await request(app).get("/call");
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
  });
});

describe("errorHandler client errors", () => {
  function echoApp() {
    const app = express();
    app.use(requestContext(log, { trustUserIdHeader: true }));
    app.use(express.json({ limit: "1kb" }));
    app.post("/echo/:id", (req, res) => {
      res.json(req.body);
    });
    app.use(notFoundHandler);
    app.use(errorHandler(log));
    return app;
  }

  it("keeps 413 for an oversized body", async () => {
    const res = await request(echoApp())
      .post("/echo/1")
      .send({ text: "a".repeat(2000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("keeps 415 for an unsupported charset", async () => {
    const res = await request(echoApp())
      .post("/echo/1")
      .set("content-type", "application/json; charset=latin9")
      .send("{}");
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("answers 400 for a badly encoded path", async () => {
    const res = await request(echoApp()).post("/echo/%ZZ");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("does not repeat the path of an unknown route", async () => {
    const res = await request(echoApp()).get("/<script>");
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Not found");
  });
});

describe("errorHandler upstream failures", () => {
  it("does not log the upstream response body", async () => {
    const quiet = createLogger("test");
    const logged = vi.spyOn(quiet, "error");
    const users = createServiceClient({
      service: "users",
      baseUrl: "http://users.test",
      fetch: async () =>
        new Response(JSON.stringify({ marker: "upstream-secret" }), { status: 500 }),
    });
    const app = express();
    app.get("/call", async () => {
      await users.get("/thing");
    });
    app.use(errorHandler(quiet));

    const res = await request(app).get("/call");

    expect(res.status).toBe(502);
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls)).not.toContain("upstream-secret");
  });
});
