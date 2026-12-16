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

  it.each([
    ["a wrong password", { ...credentials, password: "wrong-password" }],
    ["an unknown email", { ...credentials, email: "nobody@example.test" }],
  ])("logs `login failed` at warn for %s", async (_label, body) => {
    await registerUser(buildTestApp(prisma).app);
    const { app, logs } = buildTestApp(prisma);

    await request(app).post("/auth/login").send(body).expect(401);

    expect(logs.withMessage("login failed")).toEqual([expect.objectContaining({ level: "warn" })]);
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
