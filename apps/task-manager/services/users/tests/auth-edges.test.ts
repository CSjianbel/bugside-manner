// Boundary and odd-input cases for register and login: docs/contracts.md section 3.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AuthServiceResponse } from "@task-manager/shared";
import { buildTestApp, expectError, newUser, registerUser } from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

describe("auth edge cases", () => {
  it("stores and returns a 255 character email, and can log in with it", async () => {
    const email = `${"a".repeat(242)}@example.test`;
    expect(email).toHaveLength(255);
    const { app } = buildTestApp(prisma);

    const { user } = await registerUser(app, { email });

    expect(user.email).toBe(email);
    await request(app).post("/auth/login").send({ email, password: newUser.password }).expect(200);
  });

  it.each([
    ["100 accented characters", "é".repeat(100)],
    ["50 four-byte characters", "🌲".repeat(50)],
  ])("keeps a name of %s intact", async (_label, name) => {
    const { user } = await registerUser(buildTestApp(prisma).app, { name });

    expect(user.name).toBe(name);
  });

  it.each(["/auth/register", "/auth/login"])(
    "%s answers 400, not 500, for a JSON array or a form-encoded body",
    async (path) => {
      const { app } = buildTestApp(prisma);

      const array = await request(app).post(path).send([newUser]);
      const form = await request(app).post(path).type("form").send(newUser);

      expectError(array, 400, "VALIDATION_FAILED");
      expectError(form, 400, "VALIDATION_FAILED");
      expect(await prisma.user.count()).toBe(0);
    },
  );

  it.each([
    ["a lone surrogate", "Robin \ud800 Vale"],
    ["a NUL character", "Robin \u0000 Vale"],
  ])("does not fail with 500 for a name containing %s", async (_label, name) => {
    const res = await request(buildTestApp(prisma).app)
      .post("/auth/register")
      .send({ ...newUser, name });

    expect(res.status, res.text).toBe(201);
    AuthServiceResponse.parse(res.body);
  });
});
