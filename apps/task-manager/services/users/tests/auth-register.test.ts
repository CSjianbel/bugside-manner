// POST /auth/register: docs/contracts.md section 3.
import bcrypt from "bcryptjs";
import { jwtVerify } from "jose";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AuthServiceResponse } from "@task-manager/shared";
import type { PrismaClient } from "../src/db.js";
import {
  buildTestApp,
  expectError,
  expectValidationFailed,
  JWT_SECRET,
  newUser,
  registerUser,
} from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

const SEVEN_DAYS = 7 * 24 * 60 * 60;

const register = (body: object) =>
  request(buildTestApp(prisma).app).post("/auth/register").send(body);

const emailTaken = {
  formErrors: [],
  fieldErrors: { email: ["An account with this email already exists"] },
};

describe("POST /auth/register", () => {
  it("answers 201 with exactly { user, token }, without x-user-id", async () => {
    const res = await register(newUser);

    expect(res.status, res.text).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(["token", "user"]);
    // UserResponse is strict: any extra key (such as passwordHash) fails the parse.
    const { user } = AuthServiceResponse.parse(res.body);
    expect(user).toMatchObject({ email: newUser.email, name: newUser.name });
    expect(res.text).not.toContain("passwordHash");
    expect(res.text).not.toContain("$2");
    expect(res.text).not.toContain(newUser.password);
  });

  it("stores the user with a bcrypt cost 10 hash, not the password", async () => {
    const { user } = await registerUser(buildTestApp(prisma).app);

    const rows = await prisma.user.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: user.id, email: newUser.email, name: newUser.name });
    expect(rows[0]?.createdAt.toISOString()).toBe(user.createdAt);
    const hash = rows[0]?.passwordHash ?? "";
    expect(hash).toMatch(/^\$2[aby]\$10\$.{53}$/);
    expect(await bcrypt.compare(newUser.password, hash)).toBe(true);
  });

  it("trims and lowercases the email, and trims the name", async () => {
    const { user } = await registerUser(buildTestApp(prisma).app, {
      email: "  Robin.VALE@Example.Test ",
      name: "  Robin Vale  ",
    });

    expect(user.email).toBe("robin.vale@example.test");
    expect(user.name).toBe("Robin Vale");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.email).toBe("robin.vale@example.test");
    expect(row.name).toBe("Robin Vale");
  });

  it("does not trim the password", async () => {
    const password = "  spaced out password  ";
    const { user } = await registerUser(buildTestApp(prisma).app, { password });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await bcrypt.compare(password, row.passwordHash)).toBe(true);
  });

  it("ignores unknown keys, so id and passwordHash cannot be chosen by the caller", async () => {
    const chosenId = "11111111-1111-4111-8111-111111111111";
    const res = await register({ ...newUser, id: chosenId, passwordHash: "chosen", role: "OWNER" });

    expect(res.status, res.text).toBe(201);
    const { user } = AuthServiceResponse.parse(res.body);
    expect(user.id).not.toBe(chosenId);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).not.toBe("chosen");
  });

  describe("token", () => {
    it("is an HS256 JWT for the new user that expires in 7 days", async () => {
      const before = Math.floor(Date.now() / 1000);
      const { user, token } = await registerUser(buildTestApp(prisma).app);
      const after = Math.ceil(Date.now() / 1000);

      const { payload, protectedHeader } = await jwtVerify(
        token,
        new TextEncoder().encode(JWT_SECRET),
        { algorithms: ["HS256"] },
      );
      expect(protectedHeader.alg).toBe("HS256");
      expect(payload.sub).toBe(user.id);
      expect(payload.exp).toBeGreaterThanOrEqual(before + SEVEN_DAYS - 1);
      expect(payload.exp).toBeLessThanOrEqual(after + SEVEN_DAYS + 1);
    });

    it("is signed with the jwtSecret given to createApp", async () => {
      const secret = "another_test_only_secret_fedcba9876543210";
      const { token } = await registerUser(buildTestApp(prisma, secret).app);

      await expect(jwtVerify(token, new TextEncoder().encode(secret))).resolves.toBeDefined();
      await expect(jwtVerify(token, new TextEncoder().encode(JWT_SECRET))).rejects.toThrow();
    });
  });

  describe("duplicate email", () => {
    it("is 409 CONFLICT on the email field", async () => {
      await registerUser(buildTestApp(prisma).app);

      const res = await register({ ...newUser, name: "Someone Else" });

      const error = expectError(res, 409, "CONFLICT");
      expect(error.details).toEqual(emailTaken);
      expect(res.body.token).toBeUndefined();
      const rows = await prisma.user.findMany();
      expect(rows.map((r) => r.name)).toEqual([newUser.name]);
    });

    it("is detected regardless of case and surrounding spaces", async () => {
      await registerUser(buildTestApp(prisma).app);

      const res = await register({ ...newUser, email: " ROBIN.Vale@EXAMPLE.test " });

      expectError(res, 409, "CONFLICT");
      expect(await prisma.user.count()).toBe(1);
    });

    it("gives one 201 and one 409 when two registrations race", async () => {
      const { app } = buildTestApp(prisma);

      const results = await Promise.all([
        request(app).post("/auth/register").send(newUser),
        request(app)
          .post("/auth/register")
          .send({ ...newUser, email: newUser.email.toUpperCase() }),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const loser = results.filter((r) => r.status === 409);
      for (const res of loser) {
        expect(expectError(res, 409, "CONFLICT").details).toEqual(emailTaken);
      }
      expect(await prisma.user.count()).toBe(1);
    });

    it("gives one 201 and the rest 409 for a burst of registrations", async () => {
      const { app } = buildTestApp(prisma);

      const results = await Promise.all(
        Array.from({ length: 5 }, () => request(app).post("/auth/register").send(newUser)),
      );

      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
      expect(await prisma.user.count()).toBe(1);
    });
  });

  describe("validation", () => {
    it.each<[string, object, string[]]>([
      ["an empty object", {}, ["email", "name", "password"]],
      ["a missing email", { name: newUser.name, password: newUser.password }, ["email"]],
      ["a missing name", { email: newUser.email, password: newUser.password }, ["name"]],
      ["a missing password", { email: newUser.email, name: newUser.name }, ["password"]],
      ["an invalid email", { ...newUser, email: "not-an-email" }, ["email"]],
      [
        "an email over 255 characters",
        { ...newUser, email: `${"a".repeat(250)}@example.test` },
        ["email"],
      ],
      ["a blank name", { ...newUser, name: "   " }, ["name"]],
      ["a name over 100 characters", { ...newUser, name: "n".repeat(101) }, ["name"]],
      ["a 7 character password", { ...newUser, password: "a".repeat(7) }, ["password"]],
      ["a 73 byte password", { ...newUser, password: "a".repeat(73) }, ["password"]],
      [
        "37 characters that are 73 bytes",
        { ...newUser, password: `${"é".repeat(36)}a` },
        ["password"],
      ],
      ["19 emoji that are 76 bytes", { ...newUser, password: "🔑".repeat(19) }, ["password"]],
      [
        "non-string values",
        { email: 1, name: true, password: 123456789 },
        ["email", "name", "password"],
      ],
    ])("rejects %s", async (_label, body, fields) => {
      const res = await register(body);

      expectValidationFailed(res, fields);
      expect(await prisma.user.count()).toBe(0);
    });

    it("gives the schema messages as field errors", async () => {
      const res = await register({ ...newUser, email: "nope", password: "short" });

      const details = expectValidationFailed(res, ["email", "password"]);
      expect(details).toEqual({
        formErrors: [],
        fieldErrors: {
          email: ["Enter a valid email address"],
          password: ["Use at least 8 characters"],
        },
      });
    });

    it.each([
      ["8 characters", "a".repeat(8)],
      ["72 bytes", "a".repeat(72)],
      ["72 bytes of 2-byte characters", "é".repeat(36)],
      ["72 bytes of emoji", "🔑".repeat(18)],
    ])("accepts a password of %s", async (_label, password) => {
      await registerUser(buildTestApp(prisma).app, { password });
    });

    it("rejects a request with no body", async () => {
      const res = await request(buildTestApp(prisma).app).post("/auth/register");

      expectError(res, 400, "VALIDATION_FAILED");
    });

    it("rejects a body that is not JSON with INVALID_JSON", async () => {
      const res = await request(buildTestApp(prisma).app)
        .post("/auth/register")
        .set("content-type", "application/json")
        .send('{"email": ');

      expectError(res, 400, "INVALID_JSON");
    });
  });

  it("is 500, not 409, when the database fails for another reason", async () => {
    const res = await request(buildTestApp(brokenPrisma()).app)
      .post("/auth/register")
      .send(newUser);

    expectError(res, 500, "INTERNAL");
    expect(res.text).not.toContain("database is down");
  });
});

/** Every user query rejects. */
function brokenPrisma(): PrismaClient {
  const fail = async () => Promise.reject(new Error("database is down"));
  return { user: new Proxy({}, { get: () => fail }) } as unknown as PrismaClient;
}
