import request from "supertest";
import { describe, expect, it } from "vitest";
import { createLogger } from "@task-manager/shared";
import { createApp } from "../src/app.js";
import type { PrismaClient } from "../src/db.js";
import { fakeNotify, fakeUsers } from "./helpers.js";

const log = createLogger("tasks");
// The health routes touch neither the database nor other services.
const deps = {
  log,
  prisma: {} as PrismaClient,
  users: fakeUsers().client,
  notify: fakeNotify().client,
};

describe("tasks service skeleton", () => {
  it("/health is ok", async () => {
    const app = createApp({ ...deps, checkDb: async () => {} });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });

  it("/ready is 200 when the database answers", async () => {
    const app = createApp({ ...deps, checkDb: async () => {} });
    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual({ db: "ok" });
  });

  it("/ready is 503 when the database doesn't answer", async () => {
    const app = createApp({ ...deps, checkDb: async () => Promise.reject(new Error("down")) });
    const res = await request(app).get("/ready");
    expect(res.status).toBe(503);
  });

  it("echoes the request ID", async () => {
    const app = createApp({ ...deps, checkDb: async () => {} });
    const res = await request(app).get("/health").set("x-request-id", "trace-00000001");
    expect(res.headers["x-request-id"]).toBe("trace-00000001");
  });
});
