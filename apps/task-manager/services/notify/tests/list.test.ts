import { randomUUID } from "node:crypto";
import { pino } from "pino";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ErrorResponse, NotificationListResponse } from "@task-manager/shared";
import { createApp } from "../src/app.js";
import { createPrisma } from "../src/db.js";

// `GET /notifications` (docs/contracts.md §5).
const prisma = createPrisma(process.env.DATABASE_URL!);
const app = createApp({ log: pino({ level: "silent" }), checkDb: async () => {}, prisma });

const me = randomUUID();
const someoneElse = randomUUID();

beforeEach(async () => {
  await prisma.notification.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Seed = {
  id?: string;
  userId?: string;
  createdAt?: Date;
  readAt?: Date | null;
};

/** A time `seconds` after a fixed base, so ordering never depends on the database clock. */
function at(seconds: number) {
  return new Date(Date.UTC(2026, 11, 1, 9, 0, 0) + seconds * 1000);
}

/** Predictable UUIDs that sort by `n`. */
function id(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function row({ id = randomUUID(), userId = me, createdAt = at(0), readAt = null }: Seed = {}) {
  return {
    id,
    userId,
    type: "TASK_ASSIGNED" as const,
    payload: {
      taskId: randomUUID(),
      teamId: randomUUID(),
      taskTitle: "Water the office plants",
      assignedById: randomUUID(),
      assignedByName: "Robin Example",
    },
    dedupeKey: `seed-${randomUUID()}`,
    requestId: "trace-seed-0001",
    createdAt,
    readAt,
  };
}

/** Inserts the rows in the given order and returns them. */
async function seed(...seeds: Seed[]) {
  const rows = seeds.map(row);
  for (const data of rows) await prisma.notification.create({ data });
  return rows;
}

/** `count` unread rows for one user; row `i` has id(i) and is `i` seconds newer than row 0. */
async function seedMany(count: number, userId = me) {
  await prisma.notification.createMany({
    data: Array.from({ length: count }, (_, i) => row({ id: id(i), userId, createdAt: at(i) })),
  });
}

function list(query = "", callerId: string = me) {
  return request(app).get(`/notifications${query}`).set("x-user-id", callerId);
}

/** Asserts a contract-shaped 200 and returns the body. */
async function listed(query = "", callerId: string = me) {
  const res = await list(query, callerId);
  expect(res.status).toBe(200);
  expect(Object.keys(res.body).sort()).toEqual(["items", "unreadCount"]);
  // Items are strict: fails if dedupeKey, requestId or anything else leaks.
  return NotificationListResponse.parse(res.body);
}

const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe("GET /notifications: listing", () => {
  it("answers an empty list and a zero count when there is nothing", async () => {
    expect(await listed()).toEqual({ items: [], unreadCount: 0 });
  });

  it("returns each notification in the response shape, with ISO timestamps", async () => {
    const [unread, read] = await seed(
      { createdAt: new Date("2026-12-15T09:30:00.123Z") },
      {
        createdAt: new Date("2026-12-14T08:00:00.000Z"),
        readAt: new Date("2026-12-14T08:05:00.987Z"),
      },
    );

    const body = await listed();

    expect(body.items).toEqual([
      {
        id: unread!.id,
        userId: me,
        type: "TASK_ASSIGNED",
        payload: unread!.payload,
        readAt: null,
        createdAt: "2026-12-15T09:30:00.123Z",
      },
      {
        id: read!.id,
        userId: me,
        type: "TASK_ASSIGNED",
        payload: read!.payload,
        readAt: "2026-12-14T08:05:00.987Z",
        createdAt: "2026-12-14T08:00:00.000Z",
      },
    ]);
    expect(body.unreadCount).toBe(1);
  });

  it("orders newest first, whatever the insert order or read state", async () => {
    await seed(
      { id: id(1), createdAt: at(20) },
      { id: id(2), createdAt: at(30), readAt: at(31) },
      { id: id(3), createdAt: at(10) },
      { id: id(4), createdAt: at(40) },
    );

    expect(ids((await listed()).items)).toEqual([id(4), id(2), id(1), id(3)]);
  });

  it("orders by milliseconds, not whole seconds", async () => {
    await seed(
      { id: id(1), createdAt: new Date("2026-12-15T09:30:00.001Z") },
      { id: id(2), createdAt: new Date("2026-12-15T09:30:00.002Z") },
    );

    expect(ids((await listed()).items)).toEqual([id(2), id(1)]);
  });

  it("breaks createdAt ties by id ascending", async () => {
    await seed(
      { id: id(3) },
      { id: id(5) },
      { id: id(1) },
      { id: id(9), createdAt: at(1) },
      { id: id(4) },
      { id: id(2) },
    );

    expect(ids((await listed()).items)).toEqual([id(9), id(1), id(2), id(3), id(4), id(5)]);
  });

  it("applies the tie-break before cutting at the limit", async () => {
    await seed({ id: id(4) }, { id: id(2) }, { id: id(3) }, { id: id(1) });

    expect(ids((await listed("?limit=2")).items)).toEqual([id(1), id(2)]);
  });

  it("does not mark anything as read", async () => {
    await seed({}, {});

    await listed();
    const again = await listed("?unread=true");

    expect(again.items).toHaveLength(2);
    expect(again.unreadCount).toBe(2);
    expect(await prisma.notification.count({ where: { readAt: null } })).toBe(2);
  });
});

describe("GET /notifications: unread filter and count", () => {
  beforeEach(async () => {
    await seed(
      { id: id(1), createdAt: at(1) },
      { id: id(2), createdAt: at(2), readAt: at(10) },
      { id: id(3), createdAt: at(3) },
      { id: id(4), createdAt: at(4), readAt: at(10) },
      { id: id(5), createdAt: at(5) },
    );
  });

  it.each([
    ["absent", "", [5, 4, 3, 2, 1]],
    ["false", "?unread=false", [5, 4, 3, 2, 1]],
    ["true", "?unread=true", [5, 3, 1]],
  ])("with unread %s returns the right items", async (_label, query, expected) => {
    const body = await listed(query);

    expect(ids(body.items)).toEqual(expected.map(id));
    expect(body.unreadCount).toBe(3);
  });

  it.each(["?limit=1", "?unread=true&limit=1", "?unread=false&limit=1"])(
    "counts all unread notifications, not just the returned page (%s)",
    async (query) => {
      const body = await listed(query);

      expect(ids(body.items)).toEqual([id(5)]);
      expect(body.unreadCount).toBe(3);
    },
  );

  it("filters before limiting, so read rows don't use up the limit", async () => {
    const body = await listed("?unread=true&limit=2");

    expect(ids(body.items)).toEqual([id(5), id(3)]);
  });

  it("returns no items and a zero count when everything has been read", async () => {
    await prisma.notification.updateMany({ data: { readAt: at(20) } });

    expect(await listed("?unread=true")).toEqual({ items: [], unreadCount: 0 });
    const all = await listed();
    expect(all.items).toHaveLength(5);
    expect(all.unreadCount).toBe(0);
  });
});

describe("GET /notifications: limit", () => {
  it("returns at most 50 by default, the newest ones, and counts them all", async () => {
    await seedMany(105);

    const body = await listed();

    expect(ids(body.items)).toEqual(Array.from({ length: 50 }, (_, i) => id(104 - i)));
    expect(body.unreadCount).toBe(105);
  });

  it.each([1, 51, 100])("returns %i items for that limit", async (limit) => {
    await seedMany(105);

    const body = await listed(`?limit=${limit}`);

    expect(ids(body.items)).toEqual(Array.from({ length: limit }, (_, i) => id(104 - i)));
    expect(body.unreadCount).toBe(105);
  });

  it("returns everything when there are fewer than the limit", async () => {
    await seedMany(3);

    expect((await listed("?limit=100")).items).toHaveLength(3);
  });
});

describe("GET /notifications: only the caller's own", () => {
  beforeEach(async () => {
    await seed(
      { id: id(1), createdAt: at(1) },
      { id: id(2), userId: someoneElse, createdAt: at(2) },
      { id: id(3), createdAt: at(3), readAt: at(10) },
      { id: id(4), userId: someoneElse, createdAt: at(4), readAt: at(10) },
      { id: id(5), userId: someoneElse, createdAt: at(5) },
    );
  });

  it.each([
    ["", [3, 1]],
    ["?unread=true", [1]],
    ["?unread=false", [3, 1]],
    ["?limit=1", [3]],
  ])("lists and counts only the caller's (%s)", async (query, expected) => {
    const body = await listed(query);

    expect(ids(body.items)).toEqual(expected.map(id));
    expect(body.unreadCount).toBe(1);
  });

  it("gives the other user their own list", async () => {
    const body = await listed("", someoneElse);

    expect(ids(body.items)).toEqual([id(5), id(4), id(2)]);
    expect(body.unreadCount).toBe(2);
  });

  it("gives a user with no notifications an empty list", async () => {
    expect(await listed("", randomUUID())).toEqual({ items: [], unreadCount: 0 });
  });

  it.each([
    ["another user's id", `?userId=${someoneElse}`],
    ["a repeated one", `?userId=${someoneElse}&userId=${me}`],
    ["a bracketed one", `?userId[]=${someoneElse}`],
    ["one that is not a UUID", "?userId=robin"],
    ["an empty one", "?userId="],
  ])("ignores a userId query parameter: %s", async (_label, query) => {
    const body = await listed(query);

    expect(ids(body.items)).toEqual([id(3), id(1)]);
    expect(body.unreadCount).toBe(1);
  });

  it("ignores other unknown query keys", async () => {
    const body = await listed("?page=2&offset=10&sort=asc&recipientId=x&unread=true");

    expect(ids(body.items)).toEqual([id(1)]);
  });
});

describe("GET /notifications: authentication", () => {
  it.each([
    ["missing", undefined, ""],
    ["empty", "", ""],
    ["missing, with a userId in the query", undefined, `?userId=${me}`],
  ])("answers 401 when x-user-id is %s", async (_label, header, query) => {
    await seed({});
    const req = request(app).get(`/notifications${query}`).set("x-request-id", "trace-noauth-002");
    if (header !== undefined) req.set("x-user-id", header);

    const res = await req;

    expect(res.status).toBe(401);
    expect(ErrorResponse.parse(res.body).error).toMatchObject({
      code: "UNAUTHENTICATED",
      requestId: "trace-noauth-002",
    });
    expect(res.body).not.toHaveProperty("items");
    expect(res.body).not.toHaveProperty("unreadCount");
  });
});

describe("GET /notifications: validation", () => {
  // [query, the field reported in details.fieldErrors]
  it.each([
    ["unread=yes", "unread"],
    ["unread=TRUE", "unread"],
    ["unread=1", "unread"],
    ["unread=", "unread"],
    ["unread", "unread"],
    ["unread=true&unread=true", "unread"],
    ["unread=true&unread=false", "unread"],
    ["limit=0", "limit"],
    ["limit=-1", "limit"],
    ["limit=101", "limit"],
    ["limit=abc", "limit"],
    ["limit=1.5", "limit"],
    ["limit=", "limit"],
    ["limit=10&limit=10", "limit"],
    ["limit=1&limit=2", "limit"],
  ])("answers 400 for ?%s", async (query, field) => {
    const res = await list(`?${query}`).set("x-request-id", "trace-invalid-02");

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error).toMatchObject({ code: "VALIDATION_FAILED", requestId: "trace-invalid-02" });
    expect(error.details).toMatchObject({
      formErrors: expect.any(Array),
      fieldErrors: { [field]: expect.arrayContaining([expect.any(String)]) },
    });
  });

  it("reports both fields when both are invalid", async () => {
    const res = await list("?unread=yes&limit=0");

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual(["limit", "unread"]);
  });
});
