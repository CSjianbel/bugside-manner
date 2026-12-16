import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { taskAssignedDedupeKey, type TaskAssignedPayload } from "@task-manager/shared";
import { createPrisma } from "../src/db.js";

// The `Notification` table (docs/plan.md §3, notify_db) and its migration.
const prisma = createPrisma(process.env.DATABASE_URL!);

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

function row(overrides: { userId?: string; dedupeKey?: string; requestId?: string } = {}) {
  const userId = overrides.userId ?? randomUUID();
  const body = payload();
  return {
    id: randomUUID(),
    userId,
    type: "TASK_ASSIGNED" as const,
    payload: body,
    dedupeKey: taskAssignedDedupeKey(body.taskId, userId, new Date()),
    requestId: "trace-00000001",
    ...overrides,
  };
}

describe("Notification rows", () => {
  beforeEach(async () => {
    await prisma.notification.deleteMany();
  });

  it("round-trips a row with its payload intact", async () => {
    const data = row();
    data.payload = payload({
      taskTitle: 'Café "menu" \\ 東京 \u{1F680}\nsecond line',
      assignedByName: "Zoë O'Example",
    });
    await prisma.notification.create({ data });

    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: data.id } });

    expect(stored).toMatchObject({
      id: data.id,
      userId: data.userId,
      type: "TASK_ASSIGNED",
      dedupeKey: data.dedupeKey,
      requestId: "trace-00000001",
    });
    expect(stored.payload).toEqual(data.payload);
  });

  it("is unread by default and gets createdAt set to now", async () => {
    // Generous margin: the database runs in a container with its own clock.
    const margin = 60_000;
    const before = Date.now();
    const created = await prisma.notification.create({ data: row() });
    const after = Date.now();

    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: created.id } });

    expect(stored.readAt).toBeNull();
    expect(stored.createdAt).toBeInstanceOf(Date);
    expect(stored.createdAt.getTime()).toBeGreaterThanOrEqual(before - margin);
    expect(stored.createdAt.getTime()).toBeLessThanOrEqual(after + margin);
  });

  it("keeps milliseconds on createdAt and readAt", async () => {
    // "Newest first" needs sub-second order, and a repeated mark-read must
    // return the same readAt as the first one.
    const createdAt = new Date("2026-12-15T09:30:00.123Z");
    const readAt = new Date("2026-12-15T09:31:00.987Z");
    const created = await prisma.notification.create({ data: { ...row(), createdAt } });
    await prisma.notification.update({ where: { id: created.id }, data: { readAt } });

    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: created.id } });

    expect(stored.createdAt.toISOString()).toBe("2026-12-15T09:30:00.123Z");
    expect(stored.readAt?.toISOString()).toBe("2026-12-15T09:31:00.987Z");
  });

  it("rejects a duplicate dedupeKey with P2002 and keeps the original row", async () => {
    const first = row();
    await prisma.notification.create({ data: first });

    // A different recipient, id and request: the key alone must be unique.
    const second = row({ dedupeKey: first.dedupeKey, requestId: "trace-00000002" });
    await expect(prisma.notification.create({ data: second })).rejects.toMatchObject({
      code: "P2002",
    });

    const rows = await prisma.notification.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first.id, userId: first.userId });
  });

  it("lets only one of several simultaneous inserts with the same key succeed", async () => {
    const dedupeKey = `concurrent:${randomUUID()}`;

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => prisma.notification.create({ data: row({ dedupeKey }) })),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({ code: "P2002" });
      }
    }
    expect(await prisma.notification.count()).toBe(1);
  });

  it("allows many notifications for one user with different keys", async () => {
    const userId = randomUUID();
    await prisma.notification.create({ data: row({ userId }) });
    await prisma.notification.create({ data: row({ userId }) });

    expect(await prisma.notification.count({ where: { userId, readAt: null } })).toBe(2);
  });

  it("stores a 200-character dedupeKey and a 64-character requestId in full", async () => {
    const data = row({ dedupeKey: "k".repeat(200), requestId: "r".repeat(64) });
    await prisma.notification.create({ data });

    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: data.id } });

    expect(stored.dedupeKey).toBe(data.dedupeKey);
    expect(stored.requestId).toBe(data.requestId);
  });

  it.each([
    ["dedupeKey", { dedupeKey: "k".repeat(201) }],
    ["requestId", { requestId: "r".repeat(65) }],
  ])("rejects a too long %s instead of truncating it", async (_column, overrides) => {
    await expect(prisma.notification.create({ data: row(overrides) })).rejects.toMatchObject({
      code: "P2000",
    });
    expect(await prisma.notification.count()).toBe(0);
  });
});

describe("Notification table definition", () => {
  interface Column {
    name: string;
    columnType: string;
    nullable: "YES" | "NO";
    columnDefault: string | null;
  }

  // CAST: MySQL can hand information_schema strings to the driver as binary.
  async function columns() {
    const rows = await prisma.$queryRaw<Column[]>`
      SELECT CAST(COLUMN_NAME AS CHAR) AS name,
             CAST(COLUMN_TYPE AS CHAR) AS columnType,
             CAST(IS_NULLABLE AS CHAR) AS nullable,
             CAST(COLUMN_DEFAULT AS CHAR) AS columnDefault
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Notification'`;
    return new Map(rows.map((c) => [c.name, c]));
  }

  /** Index name -> its uniqueness and its columns in order. */
  async function indexes() {
    const rows = await prisma.$queryRaw<{ name: string; col: string; nonUnique: string }[]>`
      SELECT CAST(INDEX_NAME AS CHAR) AS name,
             CAST(COLUMN_NAME AS CHAR) AS col,
             CAST(NON_UNIQUE AS CHAR) AS nonUnique
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Notification'
      ORDER BY INDEX_NAME, SEQ_IN_INDEX`;
    const byName = new Map<string, { unique: boolean; columns: string[] }>();
    for (const r of rows) {
      const index = byName.get(r.name) ?? { unique: r.nonUnique === "0", columns: [] };
      index.columns.push(r.col);
      byName.set(r.name, index);
    }
    return [...byName.values()];
  }

  it("has exactly the planned columns", async () => {
    expect([...(await columns()).keys()].sort()).toEqual(
      ["createdAt", "dedupeKey", "id", "payload", "readAt", "requestId", "type", "userId"].sort(),
    );
  });

  it.each([
    ["id", "char(36)"],
    ["userId", "char(36)"],
    ["type", "enum('TASK_ASSIGNED')"],
    ["payload", "json"],
    ["dedupeKey", "varchar(200)"],
    ["requestId", "varchar(64)"],
    ["readAt", "datetime(3)"],
    ["createdAt", "datetime(3)"],
  ])("column %s is %s", async (name, type) => {
    expect((await columns()).get(name)?.columnType).toBe(type);
  });

  it("allows NULL in readAt only", async () => {
    const nullable = [...(await columns()).values()]
      .filter((c) => c.nullable === "YES")
      .map((c) => c.name);

    expect(nullable).toEqual(["readAt"]);
  });

  it("defaults createdAt to the current time in the database", async () => {
    expect((await columns()).get("createdAt")?.columnDefault).toMatch(/^CURRENT_TIMESTAMP\(3\)$/i);
  });

  it("uses id as the primary key", async () => {
    expect(await indexes()).toContainEqual({ unique: true, columns: ["id"] });
  });

  it("has a unique index on dedupeKey", async () => {
    expect(await indexes()).toContainEqual({ unique: true, columns: ["dedupeKey"] });
  });

  it("has an index on (userId, readAt), in that order", async () => {
    expect(await indexes()).toContainEqual({ unique: false, columns: ["userId", "readAt"] });
  });
});
