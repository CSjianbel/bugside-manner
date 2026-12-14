// Table layout: docs/plan.md section 3, users_db.
import { existsSync, readdirSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { createTestPrisma } from "./helpers/db.js";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

// information_schema text columns are CAST so the driver returns strings, not bytes.
async function columns(table: string): Promise<Record<string, string>> {
  const rows = await prisma.$queryRaw<{ name: string; type: string; nullable: string }[]>`
    SELECT CAST(COLUMN_NAME AS CHAR) AS name,
           CAST(COLUMN_TYPE AS CHAR) AS type,
           CAST(IS_NULLABLE AS CHAR) AS nullable
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}`;
  return Object.fromEntries(
    rows.map((r) => [
      r.name,
      // datetime precision is not part of the contract
      `${r.type.replace(/^datetime\(\d\)$/, "datetime")}${r.nullable === "YES" ? " null" : ""}`,
    ]),
  );
}

async function primaryKey(table: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ name: string }[]>`
    SELECT CAST(COLUMN_NAME AS CHAR) AS name
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND CONSTRAINT_NAME = 'PRIMARY'
    ORDER BY ORDINAL_POSITION`;
  return rows.map((r) => r.name);
}

async function foreignKeys(table: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ fk: string }[]>`
    SELECT CAST(CONCAT(COLUMN_NAME, ' -> ', REFERENCED_TABLE_NAME, '.', REFERENCED_COLUMN_NAME) AS CHAR) AS fk
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND REFERENCED_TABLE_NAME IS NOT NULL`;
  return rows.map((r) => r.fk).sort();
}

describe("users_db schema", () => {
  it("has an init migration", () => {
    const dir = new URL("../prisma/migrations/", import.meta.url);
    expect(existsSync(dir), "prisma/migrations does not exist").toBe(true);
    expect(readdirSync(dir)).toEqual(expect.arrayContaining([expect.stringMatching(/^\d+_init$/)]));
  });

  it("has exactly the User, Team and TeamMember tables", async () => {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      SELECT CAST(TABLE_NAME AS CHAR) AS name
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
    expect(rows.map((r) => r.name).sort()).toEqual(["Team", "TeamMember", "User"]);
  });

  it("User columns, primary key and unique email", async () => {
    expect(await columns("User")).toEqual({
      id: "char(36)",
      email: "varchar(255)",
      name: "varchar(100)",
      passwordHash: "varchar(255)",
      createdAt: "datetime",
      updatedAt: "datetime",
    });
    expect(await primaryKey("User")).toEqual(["id"]);

    const unique = await prisma.$queryRaw<{ cols: string }[]>`
      SELECT CAST(GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS CHAR) AS cols
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'User'
        AND NON_UNIQUE = 0 AND INDEX_NAME <> 'PRIMARY'
      GROUP BY INDEX_NAME`;
    expect(unique.map((r) => r.cols)).toEqual(["email"]);
  });

  it("Team columns, primary key and foreign key to User", async () => {
    expect(await columns("Team")).toEqual({
      id: "char(36)",
      name: "varchar(100)",
      createdBy: "char(36)",
      createdAt: "datetime",
    });
    expect(await primaryKey("Team")).toEqual(["id"]);
    expect(await foreignKeys("Team")).toEqual(["createdBy -> User.id"]);
  });

  it("TeamMember columns, composite primary key and foreign keys", async () => {
    expect(await columns("TeamMember")).toEqual({
      teamId: "char(36)",
      userId: "char(36)",
      role: "enum('OWNER','MEMBER')",
      joinedAt: "datetime",
    });
    expect(await primaryKey("TeamMember")).toEqual(["teamId", "userId"]);
    expect(await foreignKeys("TeamMember")).toEqual(["teamId -> Team.id", "userId -> User.id"]);
  });
});
