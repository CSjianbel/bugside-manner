import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ErrorResponse,
  NotificationResponse,
  taskAssignedDedupeKey,
  type TaskAssignedPayload,
} from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma } from "../src/db.js";

// `POST /notifications` (docs/contracts.md §5).
const prisma = createPrisma(process.env.DATABASE_URL!);

/** Every line the app logged in the current test. */
let logLines: Record<string, unknown>[] = [];
// Not createLogger: it is silent under test.
const log = pino(
  { level: "info" },
  { write: (line: string) => void logLines.push(JSON.parse(line)) },
);
const app = createApp({ log, checkDb: async () => {}, prisma });

beforeEach(async () => {
  await prisma.notification.deleteMany();
  logLines = [];
});

afterAll(async () => {
  await prisma.$disconnect();
});

function payload(overrides: Partial<TaskAssignedPayload> = {}): TaskAssignedPayload {
  return {
    taskId: randomUUID(),
    teamId: randomUUID(),
    taskTitle: "Water the office plants",
    assignedById: randomUUID(),
    assignedByName: "Robin Example",
    ...overrides,
  };
}

function body() {
  const userId = randomUUID();
  const data = payload();
  return {
    type: "TASK_ASSIGNED" as const,
    userId,
    payload: data,
    dedupeKey: taskAssignedDedupeKey(data.taskId, userId, new Date()),
  };
}

/** A POST with a signed-in caller (the assigner, as forwarded by the tasks service). */
function create(json: object, callerId: string = randomUUID()) {
  return request(app).post("/notifications").set("x-user-id", callerId).send(json);
}

/** Log messages about creating or deduplicating, without the per-request lines. */
function events() {
  return logLines.filter((line) => line.msg !== "request");
}

describe("POST /notifications: creating", () => {
  it("answers 201 with the new unread notification", async () => {
    const input = body();
    const margin = 60_000; // the database has its own clock
    const before = Date.now();

    const res = await create(input);

    expect(res.status).toBe(201);
    // Strict schema: fails if dedupeKey, requestId or anything else leaks.
    const notification = NotificationResponse.parse(res.body);
    expect(notification).toMatchObject({
      type: "TASK_ASSIGNED",
      userId: input.userId,
      payload: input.payload,
      readAt: null,
    });
    expect(Date.parse(notification.createdAt)).toBeGreaterThanOrEqual(before - margin);
    expect(Date.parse(notification.createdAt)).toBeLessThanOrEqual(Date.now() + margin);
  });

  it("stores one row that matches the response", async () => {
    const input = body();

    const res = await create(input);

    expect(res.status).toBe(201);
    const rows = await prisma.notification.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: res.body.id,
      userId: input.userId,
      type: "TASK_ASSIGNED",
      dedupeKey: input.dedupeKey,
      readAt: null,
    });
    expect(rows[0]!.payload).toEqual(input.payload);
    expect(rows[0]!.createdAt.toISOString()).toBe(res.body.createdAt);
  });

  it("accepts a caller who is the recipient", async () => {
    const input = body();

    const res = await create(input, input.userId);

    expect(res.status).toBe(201);
    expect(res.body.userId).toBe(input.userId);
  });

  it("creates separate notifications for different keys", async () => {
    const first = body();
    const second = { ...first, dedupeKey: `${first.dedupeKey}-again` };

    const a = await create(first);
    const b = await create(second);

    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).not.toBe(b.body.id);
    expect(await prisma.notification.count()).toBe(2);
  });

  it.each([1, 200])("accepts a dedupeKey of %i characters", async (length) => {
    const res = await create({ ...body(), dedupeKey: "k".repeat(length) });

    expect(res.status).toBe(201);
    const row = await prisma.notification.findFirstOrThrow();
    expect(row.dedupeKey).toBe("k".repeat(length));
  });

  it("keeps the longest allowed title and name, including non-ASCII text", async () => {
    const data = payload({
      taskTitle: "東".repeat(200),
      assignedByName: 'Zoë O\'Example "Z" '.padEnd(100, "é"),
    });

    const res = await create({ ...body(), payload: data });

    expect(res.status).toBe(201);
    expect(res.body.payload).toEqual(data);
    expect((await prisma.notification.findFirstOrThrow()).payload).toEqual(data);
  });

  it("strips unknown keys and ignores server-owned fields in the body", async () => {
    const input = body();
    const forged = {
      ...input,
      id: randomUUID(),
      readAt: "2020-01-01T00:00:00.000Z",
      createdAt: "2020-01-01T00:00:00.000Z",
      requestId: "forged-00000001",
      extra: "nope",
      payload: { ...input.payload, secret: "nope" },
    };

    const res = await create(forged).set("x-request-id", "trace-create-0001");

    expect(res.status).toBe(201);
    const notification = NotificationResponse.parse(res.body);
    expect(notification.id).not.toBe(forged.id);
    expect(notification.readAt).toBeNull();
    expect(notification.createdAt).not.toBe(forged.createdAt);
    expect(notification.payload).toEqual(input.payload);

    const row = await prisma.notification.findFirstOrThrow();
    expect(row.payload).toEqual(input.payload);
    expect(row.requestId).toBe("trace-create-0001");
    expect(row.readAt).toBeNull();
  });
});

describe("POST /notifications: request ID", () => {
  it("stores the incoming x-request-id on the row", async () => {
    const res = await create(body()).set("x-request-id", "trace-create-0002");

    expect(res.status).toBe(201);
    expect(res.headers["x-request-id"]).toBe("trace-create-0002");
    expect((await prisma.notification.findFirstOrThrow()).requestId).toBe("trace-create-0002");
  });

  it.each([
    ["no", undefined],
    ["a too long", "r".repeat(65)],
    ["a malformed", "bad id with spaces"],
  ])("stores the generated ID when the request has %s x-request-id", async (_label, header) => {
    const req = create(body());
    if (header) req.set("x-request-id", header);

    const res = await req;

    expect(res.status).toBe(201);
    const echoed = res.headers["x-request-id"];
    expect(echoed).toBeTruthy();
    expect(echoed).not.toBe(header);
    expect((await prisma.notification.findFirstOrThrow()).requestId).toBe(echoed);
  });
});

describe("POST /notifications: deduplication", () => {
  it("answers 200 with the existing notification for a repeated request", async () => {
    const input = body();
    const first = await create(input);

    const second = await create(input);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(NotificationResponse.parse(second.body)).toEqual(first.body);
    expect(await prisma.notification.count()).toBe(1);
  });

  it("returns the original and changes nothing when the new body differs", async () => {
    const input = body();
    const first = await create(input).set("x-request-id", "trace-first-0001");
    const original = await prisma.notification.findFirstOrThrow();

    const second = await create({ ...body(), dedupeKey: input.dedupeKey }).set(
      "x-request-id",
      "trace-second-0001",
    );

    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    // The response header is this request's ID; the row keeps the first one.
    expect(second.headers["x-request-id"]).toBe("trace-second-0001");
    expect(await prisma.notification.findMany()).toEqual([original]);
    expect(original.requestId).toBe("trace-first-0001");
  });

  it("returns a notification that has been read as read, without resetting it", async () => {
    const input = body();
    const first = await create(input);
    expect(first.status).toBe(201);
    const readAt = new Date("2026-12-15T09:31:00.987Z");
    await prisma.notification.update({ where: { id: first.body.id }, data: { readAt } });

    const second = await create(input);

    expect(second.status).toBe(200);
    expect(second.body).toEqual({ ...first.body, readAt: readAt.toISOString() });
    expect((await prisma.notification.findFirstOrThrow()).readAt).toEqual(readAt);
  });

  it("deduplicates across app instances (the database decides, not memory)", async () => {
    const other = createApp({ log, checkDb: async () => {}, prisma });
    const input = body();
    const first = await create(input);

    const second = await request(other)
      .post("/notifications")
      .set("x-user-id", randomUUID())
      .send(input);

    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
  });

  it("gives identical simultaneous requests one 201, the rest 200 and one row", async () => {
    // Several rounds, so a read-then-write implementation can't pass by luck.
    for (let round = 0; round < 5; round++) {
      await prisma.notification.deleteMany();
      const input = body();

      const responses = await Promise.all(Array.from({ length: 10 }, () => create(input)));

      expect(responses.map((r) => r.status).sort()).toEqual([...Array(9).fill(200), 201]);
      expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
      for (const res of responses) NotificationResponse.parse(res.body);
      expect(await prisma.notification.count()).toBe(1);
    }
  });
});

describe("POST /notifications: authentication", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
  ])("answers 401 when x-user-id is %s and stores nothing", async (_label, header) => {
    const req = request(app).post("/notifications").set("x-request-id", "trace-noauth-001");
    if (header !== undefined) req.set("x-user-id", header);

    const res = await req.send(body());

    expect(res.status).toBe(401);
    expect(ErrorResponse.parse(res.body).error).toMatchObject({
      code: "UNAUTHENTICATED",
      requestId: "trace-noauth-001",
    });
    expect(await prisma.notification.count()).toBe(0);
  });

  it("does not reveal an existing notification to an anonymous repeat", async () => {
    const input = body();
    expect((await create(input)).status).toBe(201);

    const res = await request(app).post("/notifications").send(input);

    expect(res.status).toBe(401);
    expect(res.body).not.toHaveProperty("payload");
  });
});

describe("POST /notifications: validation", () => {
  const valid = body();
  const without = (object: object, key: string) =>
    Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
  const withPayload = (overrides: object) => ({
    ...valid,
    payload: { ...valid.payload, ...overrides },
  });

  // [label, body, the field reported in details.fieldErrors]
  it.each<[string, object, string]>([
    ["no type", without(valid, "type"), "type"],
    ["an unknown type", { ...valid, type: "TASK_DELETED" }, "type"],
    ["no userId", without(valid, "userId"), "userId"],
    ["a userId that is not a UUID", { ...valid, userId: "robin" }, "userId"],
    ["no payload", without(valid, "payload"), "payload"],
    ["a payload that is not an object", { ...valid, payload: "plants" }, "payload"],
    ["no taskId", { ...valid, payload: without(valid.payload, "taskId") }, "payload"],
    ["a bad taskId", withPayload({ taskId: "1" }), "payload"],
    ["a bad teamId", withPayload({ teamId: "1" }), "payload"],
    ["an empty taskTitle", withPayload({ taskTitle: "" }), "payload"],
    ["a 201-character taskTitle", withPayload({ taskTitle: "t".repeat(201) }), "payload"],
    ["a bad assignedById", withPayload({ assignedById: "1" }), "payload"],
    ["an empty assignedByName", withPayload({ assignedByName: "" }), "payload"],
    ["a 101-character assignedByName", withPayload({ assignedByName: "n".repeat(101) }), "payload"],
    ["no dedupeKey", without(valid, "dedupeKey"), "dedupeKey"],
    ["an empty dedupeKey", { ...valid, dedupeKey: "" }, "dedupeKey"],
    ["a 201-character dedupeKey", { ...valid, dedupeKey: "k".repeat(201) }, "dedupeKey"],
    ["a numeric dedupeKey", { ...valid, dedupeKey: 42 }, "dedupeKey"],
  ])("answers 400 for %s", async (_label, input, field) => {
    const res = await create(input).set("x-request-id", "trace-invalid-01");

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error).toMatchObject({ code: "VALIDATION_FAILED", requestId: "trace-invalid-01" });
    expect(error.details).toMatchObject({
      formErrors: expect.any(Array),
      fieldErrors: { [field]: expect.arrayContaining([expect.any(String)]) },
    });
    expect(await prisma.notification.count()).toBe(0);
    expect(events()).not.toContainEqual(expect.objectContaining({ msg: "notification created" }));
  });

  it.each([
    ["an empty object", "{}"],
    ["an array", "[]"],
  ])("answers 400 VALIDATION_FAILED when the body is %s", async (_label, raw) => {
    const res = await request(app)
      .post("/notifications")
      .set("x-user-id", randomUUID())
      .set("content-type", "application/json")
      .send(raw);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("answers 400 VALIDATION_FAILED when there is no body at all", async () => {
    const res = await request(app).post("/notifications").set("x-user-id", randomUUID());

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("answers 400 INVALID_JSON when the body is not JSON", async () => {
    const res = await request(app)
      .post("/notifications")
      .set("x-user-id", randomUUID())
      .set("x-request-id", "trace-badjson-01")
      .set("content-type", "application/json")
      .send('{"type": ');

    expect(res.status).toBe(400);
    expect(ErrorResponse.parse(res.body).error).toMatchObject({
      code: "INVALID_JSON",
      requestId: "trace-badjson-01",
    });
    expect(await prisma.notification.count()).toBe(0);
  });

  it("rejects an invalid body even when its dedupeKey already exists", async () => {
    const input = body();
    expect((await create(input)).status).toBe(201);

    const res = await create({ ...input, userId: "robin" });

    expect(res.status).toBe(400);
  });
});

describe("POST /notifications: logging", () => {
  it("logs 'notification created' with the notification's ID", async () => {
    const res = await create(body());

    expect(res.status).toBe(201);
    expect(events()).toEqual([
      expect.objectContaining({ msg: "notification created", notificationId: res.body.id }),
    ]);
  });

  it("logs the task and recipient of the stored notification, even if a repeat differs", async () => {
    const input = body();
    await create(input);
    await create({ ...body(), dedupeKey: input.dedupeKey });

    const stored = { taskId: input.payload.taskId, recipientId: input.userId };
    expect(events()).toEqual([
      expect.objectContaining({ msg: "notification created", ...stored }),
      expect.objectContaining({ msg: "notification deduplicated", ...stored }),
    ]);
  });

  it("logs 'notification deduplicated' for a repeat, not a second 'created'", async () => {
    const input = body();
    const first = await create(input);
    logLines = [];

    const second = await create(input);

    expect(second.status).toBe(200);
    expect(events()).toEqual([
      expect.objectContaining({ msg: "notification deduplicated", notificationId: first.body.id }),
    ]);
  });
});
