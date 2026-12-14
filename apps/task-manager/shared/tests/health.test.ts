import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { healthRoutes } from "../src/index.js";

describe("healthRoutes", () => {
  it("/health is always ok", async () => {
    const app = express().use(healthRoutes({ db: async () => Promise.reject(new Error("down")) }));
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("/ready is 200 when every check passes", async () => {
    const app = express().use(healthRoutes({ db: async () => {}, cache: async () => {} }));
    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ready", checks: { db: "ok", cache: "ok" } });
  });

  it("/ready is 503 and names the failing check", async () => {
    const app = express().use(
      healthRoutes({ db: async () => {}, users: async () => Promise.reject(new Error("down")) }),
    );
    const res = await request(app).get("/ready");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "not_ready", checks: { db: "ok", users: "fail" } });
  });

  it("/ready fails a check that hangs", async () => {
    const app = express().use(healthRoutes({ db: () => new Promise(() => {}) }, 50));
    const res = await request(app).get("/ready");
    expect(res.status).toBe(503);
    expect(res.body.checks.db).toBe("fail");
  });
});
