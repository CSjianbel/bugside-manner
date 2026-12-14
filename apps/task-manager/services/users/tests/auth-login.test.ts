// POST /auth/login: docs/contracts.md section 3.
import { jwtVerify } from "jose";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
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

// bcryptjs still does the real work; the spy only records calls. This lets us check
// that an unknown email costs a compare too, without measuring time.
const { compareSpy } = vi.hoisted(() => ({ compareSpy: vi.fn() }));
vi.mock("bcryptjs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("bcryptjs")>();
  compareSpy.mockImplementation(actual.compare);
  return {
    ...actual,
    compare: compareSpy,
    default: { ...actual.default, compare: compareSpy },
  };
});

const prisma = createTestPrisma();
beforeEach(async () => {
  await resetDb(prisma);
  compareSpy.mockClear();
});
afterAll(() => prisma.$disconnect());

const SEVEN_DAYS = 7 * 24 * 60 * 60;

const login = (body: object) => request(buildTestApp(prisma).app).post("/auth/login").send(body);
const register = (overrides: Partial<typeof newUser> = {}) =>
  registerUser(buildTestApp(prisma).app, overrides);

const credentials = { email: newUser.email, password: newUser.password };

/** The error body without the per-request ID, so two failures can be compared. */
function withoutRequestId(body: { error: Record<string, unknown> }) {
  return { ...body.error, requestId: undefined };
}

describe("POST /auth/login", () => {
  it("answers 200 with exactly { user, token }, without x-user-id", async () => {
    const registered = await register();

    const res = await login(credentials);

    expect(res.status, res.text).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["token", "user"]);
    expect(AuthServiceResponse.parse(res.body).user).toEqual(registered.user);
    expect(res.text).not.toContain("passwordHash");
    expect(res.text).not.toContain("$2");
  });

  it("returns an HS256 JWT for that user that expires in 7 days", async () => {
    await register({ email: "other@example.test" });
    const { user } = await register();

    const before = Math.floor(Date.now() / 1000);
    const res = await login(credentials);
    const after = Math.ceil(Date.now() / 1000);

    expect(res.status, res.text).toBe(200);
    const { payload } = await jwtVerify(res.body.token, new TextEncoder().encode(JWT_SECRET), {
      algorithms: ["HS256"],
    });
    expect(payload.sub).toBe(user.id);
    expect(payload.exp).toBeGreaterThanOrEqual(before + SEVEN_DAYS - 1);
    expect(payload.exp).toBeLessThanOrEqual(after + SEVEN_DAYS + 1);
  });

  it("trims and lowercases the email", async () => {
    await register();

    const res = await login({ ...credentials, email: "  Robin.VALE@Example.Test " });

    expect(res.status, res.text).toBe(200);
  });

  it("accepts a 72 byte multi-byte password", async () => {
    const password = "é".repeat(36);
    await register({ password });

    const res = await login({ ...credentials, password });

    expect(res.status, res.text).toBe(200);
  });

  describe("invalid credentials", () => {
    it("gives the same 401 body for an unknown email and a wrong password", async () => {
      await register();

      const unknown = await login({ ...credentials, email: "nobody@example.test" });
      const wrong = await login({ ...credentials, password: "wrong-password" });

      for (const res of [unknown, wrong]) {
        const error = expectError(res, 401, "INVALID_CREDENTIALS");
        expect(error.message).toBe("Email or password is incorrect");
      }
      expect(withoutRequestId(unknown.body)).toEqual(withoutRequestId(wrong.body));
    });

    it("compares the password against the stored hash", async () => {
      const { user } = await register();
      const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      compareSpy.mockClear();

      await login({ ...credentials, password: "wrong-password" });

      expect(compareSpy).toHaveBeenCalledTimes(1);
      expect(compareSpy.mock.calls[0]?.slice(0, 2)).toEqual(["wrong-password", passwordHash]);
    });

    it("also runs a cost 10 bcrypt compare for an unknown email", async () => {
      const res = await login({ email: "nobody@example.test", password: "some-password" });

      expectError(res, 401, "INVALID_CREDENTIALS");
      expect(compareSpy).toHaveBeenCalledTimes(1);
      const [password, dummyHash] = compareSpy.mock.calls[0] ?? [];
      expect(password).toBe("some-password");
      // A malformed or cheaper dummy hash would return faster and give the email away.
      expect(dummyHash).toMatch(/^\$2[aby]\$10\$[./A-Za-z0-9]{53}$/);
    });

    it.each([
      ["shorter than the register minimum", "a"],
      ["longer than 72 bytes", "a".repeat(100)],
    ])("treats a password %s as wrong, not as invalid input", async (_label, password) => {
      await register();

      const res = await login({ ...credentials, password });

      expectError(res, 401, "INVALID_CREDENTIALS");
    });

    it("does not accept the right 72 byte password with extra characters on the end", async () => {
      // bcrypt silently ignores everything after byte 72.
      const password = "a".repeat(72);
      await register({ password });

      const res = await login({ ...credentials, password: `${password}extra` });

      expectError(res, 401, "INVALID_CREDENTIALS");
    });

    it("does not accept the password with different case or added spaces", async () => {
      await register();

      for (const password of [newUser.password.toUpperCase(), ` ${newUser.password} `]) {
        expectError(await login({ ...credentials, password }), 401, "INVALID_CREDENTIALS");
      }
    });

    it("does not accept another user's password", async () => {
      await register();
      await register({ email: "other@example.test", password: "other-password-123" });

      const res = await login({ ...credentials, password: "other-password-123" });

      expectError(res, 401, "INVALID_CREDENTIALS");
    });
  });

  describe("validation", () => {
    it.each<[string, object, string[]]>([
      ["an empty object", {}, ["email", "password"]],
      ["a missing email", { password: newUser.password }, ["email"]],
      ["a missing password", { email: newUser.email }, ["password"]],
      ["an empty password", { email: newUser.email, password: "" }, ["password"]],
      [
        "a password over 1000 characters",
        { email: newUser.email, password: "a".repeat(1001) },
        ["password"],
      ],
      ["an invalid email", { email: "not-an-email", password: newUser.password }, ["email"]],
      ["non-string values", { email: 1, password: 2 }, ["email", "password"]],
    ])("rejects %s", async (_label, body, fields) => {
      expectValidationFailed(await login(body), fields);
    });

    it("rejects a request with no body", async () => {
      const res = await request(buildTestApp(prisma).app).post("/auth/login");

      expectError(res, 400, "VALIDATION_FAILED");
    });

    it("rejects a body that is not JSON with INVALID_JSON", async () => {
      const res = await request(buildTestApp(prisma).app)
        .post("/auth/login")
        .set("content-type", "application/json")
        .send("email=robin");

      expectError(res, 400, "INVALID_JSON");
    });
  });

  it("is 500, not 401, when the database fails", async () => {
    const fail = async () => Promise.reject(new Error("database is down"));
    const broken = { user: new Proxy({}, { get: () => fail }) } as unknown as PrismaClient;

    const res = await request(buildTestApp(broken).app).post("/auth/login").send(credentials);

    expectError(res, 500, "INTERNAL");
  });
});
