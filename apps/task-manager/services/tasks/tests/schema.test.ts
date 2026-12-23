/**
 * Database tests for the `Task` model (docs/plan.md §3, docs/contracts.md §4).
 * They run against the throwaway test DB and delete only the rows they create.
 */
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, describe, expect, it } from "vitest";
import { createPrisma } from "../src/db.js";

const prisma = createPrisma(process.env.DATABASE_URL ?? "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every row gets a team from this list, so cleanup can't touch anyone else's data. */
const teamIds: string[] = [];

function newTeamId() {
  const id = randomUUID();
  teamIds.push(id);
  return id;
}

/** The smallest valid task: everything else must come from defaults or be nullable. */
function minimalTask() {
  return { teamId: newTeamId(), title: "Water the office ferns", creatorId: randomUUID() };
}

/** `length` code points mixing 2-, 3- and 4-byte UTF-8 characters. */
function multibyte(length: number) {
  const chars = ["é", "漢", "🌿", "ß"];
  return Array.from({ length }, (_, i) => chars[i % chars.length]).join("");
}

afterAll(async () => {
  // `?.` so a missing model fails the tests themselves, not the cleanup as well.
  await prisma.task?.deleteMany({ where: { teamId: { in: teamIds } } });
  await prisma.$disconnect();
});

describe("Task defaults and nullable columns", () => {
  it("fills in id, status, createdAt and updatedAt", async () => {
    const before = Date.now();
    const task = await prisma.task.create({ data: minimalTask() });

    expect(task.id).toMatch(UUID);
    expect(task.status).toBe("TODO");
    // A minute of slack in case the DB clock (if it sets the default) differs from ours.
    expect(Math.abs(task.createdAt.getTime() - before)).toBeLessThan(60_000);
    expect(Math.abs(task.updatedAt.getTime() - before)).toBeLessThan(60_000);
  });

  it("leaves description, assigneeId and dueDate null when not given", async () => {
    const created = await prisma.task.create({ data: minimalTask() });
    const task = await prisma.task.findUniqueOrThrow({ where: { id: created.id } });

    expect(task.description).toBeNull();
    expect(task.assigneeId).toBeNull();
    expect(task.dueDate).toBeNull();
  });

  it("can set the nullable columns and clear them again", async () => {
    const assigneeId = randomUUID();
    const created = await prisma.task.create({
      data: {
        ...minimalTask(),
        description: "Twice a week",
        assigneeId,
        dueDate: new Date("2027-01-15"),
      },
    });
    expect(created.assigneeId).toBe(assigneeId);

    const cleared = await prisma.task.update({
      where: { id: created.id },
      data: { description: null, assigneeId: null, dueDate: null },
    });
    expect(cleared.description).toBeNull();
    expect(cleared.assigneeId).toBeNull();
    expect(cleared.dueDate).toBeNull();
  });

  it("stores each of the three statuses", async () => {
    const { id } = await prisma.task.create({ data: minimalTask() });

    for (const status of ["IN_PROGRESS", "DONE", "TODO"] as const) {
      await prisma.task.update({ where: { id }, data: { status } });
      const task = await prisma.task.findUniqueOrThrow({ where: { id } });
      expect(task.status).toBe(status);
    }
  });
});

describe("Task text columns", () => {
  it("round-trips a 200-character multibyte title", async () => {
    const title = multibyte(200);
    const { id } = await prisma.task.create({ data: { ...minimalTask(), title } });

    const task = await prisma.task.findUniqueOrThrow({ where: { id } });
    expect(task.title).toBe(title);
  });

  it("rejects a 201-character title instead of truncating it", async () => {
    const data = { ...minimalTask(), title: "x".repeat(201) };

    await expect(prisma.task.create({ data })).rejects.toMatchObject({ code: "P2000" });
    expect(await prisma.task.count({ where: { teamId: data.teamId } })).toBe(0);
  });

  it("round-trips a description of 10,000 multibyte characters", async () => {
    const description = multibyte(10_000);
    const { id } = await prisma.task.create({ data: { ...minimalTask(), description } });

    const task = await prisma.task.findUniqueOrThrow({ where: { id } });
    expect(task.description).toBe(description);
  });
});

describe("Task dates", () => {
  it.each(["2027-03-05", "2027-12-31", "2028-02-29"])(
    "keeps dueDate %s on the same calendar day",
    async (day) => {
      const { id } = await prisma.task.create({
        data: { ...minimalTask(), dueDate: new Date(day) },
      });

      const task = await prisma.task.findUniqueOrThrow({ where: { id } });
      expect(task.dueDate?.toISOString()).toBe(`${day}T00:00:00.000Z`);

      const [row] = await prisma.$queryRaw<{ day: string }[]>`
        SELECT DATE_FORMAT(dueDate, '%Y-%m-%d') AS day FROM Task WHERE id = ${id}`;
      expect(row?.day).toBe(day);
    },
  );

  it("keeps the milliseconds of createdAt and updatedAt", async () => {
    const at = new Date("2026-03-04T05:06:07.089Z");
    const { id } = await prisma.task.create({
      data: { ...minimalTask(), createdAt: at, updatedAt: at },
    });

    const task = await prisma.task.findUniqueOrThrow({ where: { id } });
    expect(task.createdAt.toISOString()).toBe("2026-03-04T05:06:07.089Z");
    expect(task.updatedAt.toISOString()).toBe("2026-03-04T05:06:07.089Z");
  });

  it("advances updatedAt on update and leaves createdAt alone", async () => {
    const created = await prisma.task.create({ data: minimalTask() });
    await sleep(20);

    const updated = await prisma.task.update({
      where: { id: created.id },
      data: { assigneeId: randomUUID() },
    });

    expect(updated.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
    expect(updated.createdAt.toISOString()).toBe(created.createdAt.toISOString());
  });

  it("returns the same updatedAt from the update and from a later read", async () => {
    // The notification dedupe key is built from this value (contracts §4).
    const { id } = await prisma.task.create({ data: minimalTask() });
    const updated = await prisma.task.update({
      where: { id },
      data: { assigneeId: randomUUID() },
    });

    const reread = await prisma.task.findUniqueOrThrow({ where: { id } });
    expect(reread.updatedAt.toISOString()).toBe(updated.updatedAt.toISOString());
  });
});

describe("Task table", () => {
  it("has the column types from the plan", async () => {
    const rows = await prisma.$queryRaw<{ name: string; type: string; nullable: string }[]>`
      SELECT COLUMN_NAME AS name, CAST(COLUMN_TYPE AS CHAR) AS type, IS_NULLABLE AS nullable
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Task'`;
    const columns = Object.fromEntries(
      rows.map((r) => [
        r.name,
        `${r.type.toLowerCase()} ${r.nullable === "YES" ? "null" : "not null"}`,
      ]),
    );

    expect(columns).toEqual({
      id: "char(36) not null",
      teamId: "char(36) not null",
      title: "varchar(200) not null",
      description: "text null",
      status: "enum('todo','in_progress','done') not null",
      creatorId: "char(36) not null",
      assigneeId: "char(36) null",
      dueDate: "date null",
      createdAt: "datetime(3) not null",
      updatedAt: "datetime(3) not null",
      deletedAt: "datetime(3) null",
      deletedById: "char(36) null",
    });
  });

  it("indexes (teamId, status) and (assigneeId), with id as the only unique key", async () => {
    const rows = await prisma.$queryRaw<{ name: string; column: string; unique: number }[]>`
      SELECT INDEX_NAME AS name, COLUMN_NAME AS \`column\`, (NON_UNIQUE = 0) AS \`unique\`
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Task'
      ORDER BY INDEX_NAME, SEQ_IN_INDEX`;

    const indexes = new Map<string, { columns: string[]; unique: boolean }>();
    for (const row of rows) {
      const index = indexes.get(row.name) ?? { columns: [], unique: Number(row.unique) === 1 };
      index.columns.push(row.column);
      indexes.set(row.name, index);
    }
    const describeIndex = (i: { columns: string[]; unique: boolean }) =>
      `${i.unique ? "unique " : ""}(${i.columns.join(", ")})`;
    const all = [...indexes.values()].map(describeIndex);

    expect(all).toContain("(teamId, status)");
    expect(all).toContain("(assigneeId)");
    expect(all.filter((i) => i.startsWith("unique"))).toEqual(["unique (id)"]);
  });

  it("has no foreign keys (teams and users live in another schema)", async () => {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Task' AND CONSTRAINT_TYPE = 'FOREIGN KEY'`;
    const [table] = await prisma.$queryRaw<{ found: bigint }[]>`
      SELECT COUNT(*) AS found FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Task'`;

    expect(Number(table?.found)).toBe(1);
    expect(rows).toEqual([]);
  });
});
