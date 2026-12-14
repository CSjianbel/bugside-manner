import { pino } from "pino";
import request from "supertest";
import { expect } from "vitest";
import { AuthServiceResponse, ErrorResponse, ValidationErrorDetails } from "@task-manager/shared";
import { createApp } from "../../src/app.js";
import type { PrismaClient } from "../../src/db.js";

/** Set by vitest.config.ts. */
export const JWT_SECRET = process.env.JWT_SECRET ?? "";

export type LogLine = { level: string; msg?: string } & Record<string, unknown>;

/** A logger that keeps every line in memory, so tests can check what was (not) logged. */
export function createLogCapture() {
  const raw: string[] = [];
  const log = pino(
    { level: "trace", formatters: { level: (label) => ({ level: label }) } },
    { write: (line: string) => void raw.push(line) },
  );
  return {
    log,
    /** Everything written, as one string. */
    text: () => raw.join(""),
    lines: () => raw.map((line) => JSON.parse(line) as LogLine),
    withMessage: (msg: string) =>
      raw.map((line) => JSON.parse(line) as LogLine).filter((line) => line.msg === msg),
  };
}

/** The app wired to the given database, with captured logs. */
export function buildTestApp(prisma: PrismaClient, jwtSecret: string = JWT_SECRET) {
  const logs = createLogCapture();
  const app = createApp({ log: logs.log, checkDb: async () => {}, prisma, jwtSecret });
  return { app, logs };
}

export type TestApp = ReturnType<typeof buildTestApp>["app"];

export const newUser = {
  email: "robin.vale@example.test",
  name: "Robin Vale",
  password: "correct-horse-battery",
};

/** Registers a user through the API and returns the parsed `{ user, token }`. */
export async function registerUser(app: TestApp, overrides: Partial<typeof newUser> = {}) {
  const res = await request(app)
    .post("/auth/register")
    .send({ ...newUser, ...overrides });
  expect(res.status, res.text).toBe(201);
  return AuthServiceResponse.parse(res.body);
}

/** Checks status and code against the standard error body and returns the error. */
export function expectError(res: request.Response, status: number, code: string) {
  expect(res.status, res.text).toBe(status);
  const { error } = ErrorResponse.parse(res.body);
  expect(error.code).toBe(code);
  expect(error.requestId).toBe(res.headers["x-request-id"]);
  return error;
}

/** 400 VALIDATION_FAILED with a message on exactly these fields. */
export function expectValidationFailed(res: request.Response, fields: string[]) {
  const error = expectError(res, 400, "VALIDATION_FAILED");
  const details = ValidationErrorDetails.parse(error.details);
  expect(Object.keys(details.fieldErrors).sort()).toEqual([...fields].sort());
  return details;
}
