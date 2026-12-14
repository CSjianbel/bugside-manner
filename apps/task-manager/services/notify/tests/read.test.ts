import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ErrorResponse,
  NotificationListResponse,
  NotificationResponse,
} from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma } from "../src/db.js";

// `POST /notifications/:id/read` (docs/contracts.md §5).
const prisma = createPrisma(process.env.DATABASE_URL!);

/** Every line the app logged in the current test. */
let logLines: Record<string, unknown>[] = [];
// Not createLogger: it is silent under test.
const log = pino(
  { level: "info" },
  { write: (line: string) => void logLines.push(JSON.parse(line)) },
);
const app = createApp({ log, checkDb: async () => {}, prisma });

const me = randomUUID();
const someoneElse = randomUUID();

beforeEach(async () => {
  await prisma.notification.deleteMany();
  logLines = [];
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Inserts one notification (unread and mine unless told otherwise). */
function seed({ userId = me, readAt = null as Date | null } = {}) {
  return prisma.notification.create({
    data: {
      userId,
      type: "TASK_ASSIGNED",
      payload: {
        taskId: randomUUID(),
        teamId: randomUUID(),
        taskTitle: "Water the office plants",
        assignedById: randomUUID(),
        assignedByName: "Robin Example",
      },
      dedupeKey: `seed-${randomUUID()}`,
      requestId: "trace-seed-0001",
      createdAt: new Date("2026-12-01T09:00:00.000Z"),
      readAt,
    },
  });
}

function markRead(id: string, callerId: string = me) {
  return request(app).post(`/notifications/${id}/read`).set("x-user-id", callerId);
}

function stored(id: string) {
  return prisma.notification.findUniqueOrThrow({ where: { id } });
}

function allRows() {
  return prisma.notification.findMany({ orderBy: { id: "asc" } });
}

function readLogs() {
  return logLines.filter((line) => line.msg === "notification read");
}

/**
 * Asserts the contract's 404. The message check tells it apart from the
 * catch-all 404 of a route that doesn't exist. Returns the message.
 */
function expectNotFound(res: request.Response) {
  expect(res.status).toBe(404);
  const { error } = ErrorResponse.parse(res.body);
  expect(error.code).toBe("NOT_FOUND");
  expect(error.message).not.toMatch(/no route/i);
  expect(res.body).not.toHaveProperty("payload");
  return error.message;
}

describe("POST /notifications/:id/read: marking", () => {
  it("answers 200 with the notification, now read", async () => {
    const row = await seed();
    const margin = 60_000; // the database has its own clock
    const before = Date.now();

    const res = await markRead(row.id);

    expect(res.status).toBe(200);
    // Strict schema: fails if dedupeKey, requestId or anything else leaks.
    const notification = NotificationResponse.parse(res.body);
    expect(notification).toEqual({
      id: row.id,
      userId: me,
      type: "TASK_ASSIGNED",
      payload: row.payload,
      readAt: expect.any(String),
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    expect(Date.parse(notification.readAt!)).toBeGreaterThanOrEqual(before - margin);
    expect(Date.parse(notification.readAt!)).toBeLessThanOrEqual(Date.now() + margin);
  });

  it("saves the same readAt it returns and changes no other column", async () => {
    const row = await seed();

    const res = await markRead(row.id);

    expect(res.status).toBe(200);
    const after = await stored(row.id);
    expect(after.readAt?.toISOString()).toBe(res.body.readAt);
    expect(after).toEqual({ ...row, readAt: after.readAt });
  });

  it("marks only the addressed notification", async () => {
    const target = await seed();
    const mine = await seed();
    const theirs = await seed({ userId: someoneElse });

    expect((await markRead(target.id)).status).toBe(200);

    expect((await stored(mine.id)).readAt).toBeNull();
    expect((await stored(theirs.id)).readAt).toBeNull();
  });

  it("ignores a body and server-owned fields in it", async () => {
    const row = await seed();
    const other = await seed({ userId: someoneElse });

    const res = await markRead(row.id).send({
      id: other.id,
      userId: someoneElse,
      readAt: "2020-01-01T00:00:00.000Z",
      payload: { taskTitle: "forged" },
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: row.id, userId: me, payload: row.payload });
    expect(res.body.readAt).not.toBe("2020-01-01T00:00:00.000Z");
    expect(await stored(other.id)).toEqual(other);
  });

  it("ignores a body that is not JSON content", async () => {
    const row = await seed();

    const res = await markRead(row.id).set("content-type", "text/plain").send("read it");

    expect(res.status).toBe(200);
    expect(res.body.readAt).toEqual(expect.any(String));
  });
});

describe("POST /notifications/:id/read: already read", () => {
  const readAt = new Date("2026-12-02T10:11:12.345Z");

  it("answers 200 and leaves readAt unchanged", async () => {
    const row = await seed({ readAt });

    const res = await markRead(row.id);

    expect(res.status).toBe(200);
    expect(NotificationResponse.parse(res.body).readAt).toBe(readAt.toISOString());
    expect(await stored(row.id)).toEqual(row);
    expect(readLogs()).toEqual([]);
  });

  it("returns the same response when repeated", async () => {
    const row = await seed();

    const first = await markRead(row.id);
    const second = await markRead(row.id);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body).toEqual(first.body);
    expect((await stored(row.id)).readAt?.toISOString()).toBe(first.body.readAt);
  });
});

describe("POST /notifications/:id/read: not found", () => {
  it("answers 404 for an id that doesn't exist and changes nothing", async () => {
    await seed();
    const before = await allRows();

    const res = await markRead(randomUUID()).set("x-request-id", "trace-missing-01");

    expectNotFound(res);
    expect(res.body.error.requestId).toBe("trace-missing-01");
    expect(await allRows()).toEqual(before);
    expect(readLogs()).toEqual([]);
  });

  it.each([
    ["unread", null],
    ["already read", new Date("2026-12-02T10:11:12.345Z")],
  ])("answers 404 for someone else's %s notification", async (_label, readAt) => {
    const theirs = await seed({ userId: someoneElse, readAt });

    const res = await markRead(theirs.id);

    expectNotFound(res);
    expect(await stored(theirs.id)).toEqual(theirs);
    expect(readLogs()).toEqual([]);
  });

  it("gives the same code and message for missing and someone else's", async () => {
    const theirs = await seed({ userId: someoneElse });

    const notMine = await markRead(theirs.id);
    const missing = await markRead(randomUUID());

    expect(expectNotFound(notMine)).toBe(expectNotFound(missing));
    // Only the request ID may differ.
    expect({ ...notMine.body.error, requestId: null }).toEqual({
      ...missing.body.error,
      requestId: null,
    });
  });

  it("does not let a userId in the query or body stand in for the caller", async () => {
    const theirs = await seed({ userId: someoneElse });

    const res = await request(app)
      .post(`/notifications/${theirs.id}/read?userId=${someoneElse}`)
      .set("x-user-id", me)
      .send({ userId: someoneElse });

    expectNotFound(res);
    expect(await stored(theirs.id)).toEqual(theirs);
  });
});

describe("POST /notifications/:id/read: authentication", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
  ])("answers 401 when x-user-id is %s and changes nothing", async (_label, header) => {
    const row = await seed();
    const req = request(app)
      .post(`/notifications/${row.id}/read`)
      .set("x-request-id", "trace-noauth-003");
    if (header !== undefined) req.set("x-user-id", header);

    const res = await req;

    expect(res.status).toBe(401);
    expect(ErrorResponse.parse(res.body).error).toMatchObject({
      code: "UNAUTHENTICATED",
      requestId: "trace-noauth-003",
    });
    expect(res.body).not.toHaveProperty("payload");
    expect(await stored(row.id)).toEqual(row);
    expect(readLogs()).toEqual([]);
  });
});

describe("POST /notifications/:id/read: validation", () => {
  it.each(["1", "not-a-uuid", "12345678-1234-1234-1234-12345678901", `${randomUUID()}x`])(
    "answers 400 for the id %s",
    async (id) => {
      const row = await seed();

      const res = await markRead(id).set("x-request-id", "trace-invalid-03");

      expect(res.status).toBe(400);
      const { error } = ErrorResponse.parse(res.body);
      expect(error).toMatchObject({ code: "VALIDATION_FAILED", requestId: "trace-invalid-03" });
      expect(error.details).toMatchObject({
        formErrors: expect.any(Array),
        fieldErrors: { id: expect.arrayContaining([expect.any(String)]) },
      });
      expect(await stored(row.id)).toEqual(row);
    },
  );
});

describe("POST /notifications/:id/read: logging", () => {
  it("logs 'notification read' with the notification's ID, once", async () => {
    const row = await seed();

    const first = await markRead(row.id).set("x-request-id", "trace-read-0001");
    await markRead(row.id);
    await markRead(row.id);

    expect(first.status).toBe(200);
    expect(readLogs()).toEqual([expect.objectContaining({ notificationId: row.id })]);
  });

  it("logs once and gives everyone the same readAt for simultaneous requests", async () => {
    // Several rounds, so a read-then-write implementation can't pass by luck.
    for (let round = 0; round < 5; round++) {
      const row = await seed();
      logLines = [];

      const responses = await Promise.all(Array.from({ length: 10 }, () => markRead(row.id)));

      expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));
      for (const res of responses) NotificationResponse.parse(res.body);
      const readAt = (await stored(row.id)).readAt?.toISOString();
      expect(readAt).toBeDefined();
      expect(responses.map((r) => r.body.readAt)).toEqual(Array(10).fill(readAt));
      expect(readLogs()).toEqual([expect.objectContaining({ notificationId: row.id })]);
    }
  });
});

describe("POST /notifications/:id/read: effect on the list", () => {
  async function list(query = "", callerId: string = me) {
    const res = await request(app).get(`/notifications${query}`).set("x-user-id", callerId);
    expect(res.status).toBe(200);
    return NotificationListResponse.parse(res.body);
  }

  it("drops the unread count and removes it from the unread filter", async () => {
    const target = await seed();
    const other = await seed();
    await seed({ userId: someoneElse });

    const res = await markRead(target.id);

    expect(res.status).toBe(200);
    const unread = await list("?unread=true");
    expect(unread.unreadCount).toBe(1);
    expect(unread.items.map((item) => item.id)).toEqual([other.id]);
    const all = await list();
    expect(all.items).toHaveLength(2);
    expect(all.items.find((item) => item.id === target.id)).toEqual(res.body);
    expect((await list("", someoneElse)).unreadCount).toBe(1);
  });

  it("leaves the count alone when an already read one is marked again", async () => {
    const target = await seed({ readAt: new Date("2026-12-02T10:11:12.345Z") });
    await seed();

    expect((await markRead(target.id)).status).toBe(200);

    expect((await list()).unreadCount).toBe(1);
  });
});
