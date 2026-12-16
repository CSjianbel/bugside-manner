import request from "supertest";
import { describe, expect, it } from "vitest";
import { createLogger } from "@task-manager/shared";
import { createApp } from "../src/app.js";
import type { PrismaClient } from "../src/db.js";

const log = createLogger("notify");
// The health routes never touch the database client.
const prisma = {} as PrismaClient;

describe("notify service skeleton", () => {
  it("/health is ok", async () => {
    const app = createApp({ log, checkDb: async () => {}, prisma });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });

  it("/ready is 200 when the database answers", async () => {
    const app = createApp({ log, checkDb: async () => {}, prisma });
    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ db: "ok" });
  });

  it("/ready is 503 when the database doesn't answer", async () => {
    const app = createApp({ log, checkDb: async () => Promise.reject(new Error("down")), prisma });
    const res = await request(app).get("/ready");
    expect(res.status).toBe(503);
  });

  it("echoes the request ID", async () => {
    const app = createApp({ log, checkDb: async () => {}, prisma });
    const res = await request(app).get("/health").set("x-request-id", "trace-00000001");
    expect(res.headers["x-request-id"]).toBe("trace-00000001");
  });
});
