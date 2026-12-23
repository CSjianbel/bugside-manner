// Logging side effects of register and login: docs/contracts.md section 3.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, newUser, registerUser } from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

const credentials = { email: newUser.email, password: newUser.password };

describe("auth logging", () => {
  it("logs `user registered` with the userId", async () => {
    const { app, logs } = buildTestApp(prisma);

    const { user } = await registerUser(app);

    expect(logs.withMessage("user registered")).toEqual([
      expect.objectContaining({ level: "info", userId: user.id }),
    ]);
  });

  it("logs `login succeeded` with the userId", async () => {
    const { user } = await registerUser(buildTestApp(prisma).app);
    const { app, logs } = buildTestApp(prisma);

    await request(app).post("/auth/login").send(credentials).expect(200);

    expect(logs.withMessage("login succeeded")).toEqual([
      expect.objectContaining({ level: "info", userId: user.id }),
    ]);
    expect(logs.withMessage("login failed")).toEqual([]);
  });

  it("logs a wrong password as the reason, with the account's userId", async () => {
    const { user } = await registerUser(buildTestApp(prisma).app);
    const { app, logs } = buildTestApp(prisma);

    await request(app)
      .post("/auth/login")
      .send({ ...credentials, password: "wrong-password" })
      .expect(401);

    expect(logs.withMessage("login failed")).toEqual([
      expect.objectContaining({ level: "warn", reason: "wrong password", userId: user.id }),
    ]);
    expect(logs.withMessage("login succeeded")).toEqual([]);
  });

  it("logs an unknown email as the reason, without a userId", async () => {
    await registerUser(buildTestApp(prisma).app);
    const { app, logs } = buildTestApp(prisma);

    await request(app)
      .post("/auth/login")
      .send({ ...credentials, email: "nobody@example.test" })
      .expect(401);

    const failures = logs.withMessage("login failed");
    expect(failures).toEqual([expect.objectContaining({ level: "warn", reason: "unknown email" })]);
    expect(failures[0]).not.toHaveProperty("userId");
    expect(logs.withMessage("login succeeded")).toEqual([]);
  });

  it("never logs an email, password, token or hash", async () => {
    const { app, logs } = buildTestApp(prisma);

    const registered = await registerUser(app);
    await request(app).post("/auth/register").send(newUser).expect(409);
    await request(app)
      .post("/auth/register")
      .send({ ...newUser, email: "short.pw@example.test", password: "tiny-pw" })
      .expect(400);
    const loggedIn = await request(app).post("/auth/login").send(credentials).expect(200);
    await request(app)
      .post("/auth/login")
      .send({ ...credentials, password: "wrong-password" })
      .expect(401);
    await request(app)
      .post("/auth/login")
      .send({ ...credentials, email: "nobody@example.test" })
      .expect(401);

    const text = logs.text().toLowerCase();
    for (const secret of [
      "@example.test",
      newUser.password,
      "wrong-password",
      "tiny-pw",
      registered.token,
      loggedIn.body.token as string,
      "$2b$",
      "$2a$",
    ]) {
      expect(text).not.toContain(secret.toLowerCase());
    }
  });
});
