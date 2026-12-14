import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createLogger } from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { JWT_SECRET } from "./helpers/app.js";
import { createTestPrisma } from "./helpers/db.js";

const log = createLogger("users");
const prisma = createTestPrisma();
const deps = { log, prisma, jwtSecret: JWT_SECRET };
afterAll(() => prisma.$disconnect());

describe("users service skeleton", () => {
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
