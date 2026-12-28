import { execFile, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createConnection, type Connection, type ConnectionOptions } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * What the triage tool's login can do on its own. These tests use a plain MySQL
 * client on purpose: nothing of the triage tool's own checks is involved.
 */
const { TEST_DB_HOST, TEST_DB_PORT, TEST_DB_CONTAINER } = process.env;
const PASSWORD = "triage_test_pw";
const SCRIPT = readFileSync(new URL("../../db/triage-login.sh", import.meta.url), "utf8");
const USER_ID = "00000000-0000-4000-8000-000000000001";
const DENIED = /denied/;

const connectAs = (user: string, password: string, options: ConnectionOptions = {}) =>
  createConnection({
    host: TEST_DB_HOST,
    port: Number(TEST_DB_PORT),
    user,
    password,
    allowPublicKeyRetrieval: true, // MySQL 8's password login without TLS. This is loopback.
    ...options,
  });

const asTriage = (options?: ConnectionOptions) => connectAs("triage_ro", PASSWORD, options);

/** Runs the script the way `npm run triage:db` does: inside the MySQL container. */
function createLogin(password = PASSWORD) {
  const args = ["exec", "-i", "-e", `TRIAGE_DB_PASSWORD=${password}`, TEST_DB_CONTAINER!, "bash"];
  const { status, stdout, stderr } = spawnSync("docker", args, { input: SCRIPT, encoding: "utf8" });
  return { status, output: stdout + stderr };
}

let root: Connection;
let triage: Connection;

beforeAll(async () => {
  if (!TEST_DB_CONTAINER) throw new Error("Run these tests through `npm run with-test-db --`.");
  await Promise.all(
    ["users", "tasks", "notify"].map((service) => {
      const cwd = fileURLToPath(new URL(`../../services/${service}`, import.meta.url));
      return promisify(execFile)("npx", ["prisma", "migrate", "deploy"], { cwd });
    }),
  );
  root = await connectAs("root", "root_dev_pw");
  const created = createLogin();
  expect(created.status, created.output).toBe(0);
  triage = await asTriage();
});

afterAll(async () => {
  await root?.query("DELETE FROM users_db.User WHERE id = ?", [USER_ID]);
  await triage?.end();
  await root?.end();
});

beforeEach(async () => {
  await root.query(
    `REPLACE INTO users_db.User (id, email, name, passwordHash, updatedAt)
     VALUES (?, 'ada@example.test', 'Ada', 'made-up-hash', NOW())`,
    [USER_ID],
  );
});

/** Everything about the row that the tests try to change. */
async function storedUser() {
  const [rows] = await root.query("SELECT * FROM users_db.User WHERE id = ?", [USER_ID]);
  return rows;
}

describe("what the triage login can read", () => {
  it("reads the records of every service", async () => {
    const [users] = await triage.query("SELECT name FROM users_db.User WHERE id = ?", [USER_ID]);
    expect(users).toEqual([{ name: "Ada" }]);

    for (const table of ["users_db.Team", "users_db.TeamMember", "tasks_db.Task"]) {
      await expect(triage.query(`SELECT * FROM ${table} LIMIT 1`)).resolves.toBeDefined();
    }
    await expect(triage.query("SELECT * FROM notify_db.Notification")).resolves.toBeDefined();
  });

  it.each([
    "SELECT passwordHash FROM users_db.User",
    "SELECT * FROM users_db.User",
    "SELECT id FROM users_db.User WHERE passwordHash LIKE 'made%'",
    "SELECT id FROM users_db.User ORDER BY passwordHash",
    "SELECT User, authentication_string FROM mysql.user",
  ])("can't read or test a password hash: %s", async (sql) => {
    await expect(triage.query(sql)).rejects.toThrow(DENIED);
  });

  it("doesn't see the password hash in the schema", async () => {
    const [rows] = await triage.query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'users_db' AND TABLE_NAME = 'User'",
    );
    const names = (rows as { name: string }[]).map(({ name }) => name);
    expect(names).toContain("email");
    expect(names).not.toContain("passwordHash");
  });
});

describe("what the triage login can't do", () => {
  it.each([
    ["insert", "INSERT INTO users_db.Team (id, name, createdBy) VALUES ('t', 'T', 'u')"],
    ["replace", "REPLACE INTO users_db.Team (id, name, createdBy) VALUES ('t', 'T', 'u')"],
    ["update", "UPDATE users_db.User SET name = 'Eve'"],
    ["update through a CTE", "WITH a AS (SELECT 1) UPDATE users_db.User SET name = 'Eve'"],
    ["delete", "DELETE FROM users_db.User"],
    ["truncate", "TRUNCATE TABLE users_db.User"],
    ["lock rows for a change", "SELECT id FROM users_db.User FOR UPDATE"],
    ["lock a table", "LOCK TABLES users_db.User READ"],
    ["create a table", "CREATE TABLE users_db.Extra (id INT)"],
    ["create a temporary table", "CREATE TEMPORARY TABLE users_db.Extra (id INT)"],
    ["change a table", "ALTER TABLE users_db.User ADD COLUMN extra INT"],
    ["add an index", "CREATE INDEX extra ON users_db.User (name)"],
    ["drop a table", "DROP TABLE users_db.TeamMember"],
    ["create a schema", "CREATE DATABASE extra_db"],
    ["drop a schema", "DROP DATABASE users_db"],
    ["export to a file", "SELECT id FROM users_db.User INTO OUTFILE '/tmp/export.txt'"],
    ["dump to a file", "SELECT id FROM users_db.User LIMIT 1 INTO DUMPFILE '/tmp/dump.txt'"],
    ["load a file", "LOAD DATA INFILE '/etc/passwd' INTO TABLE users_db.User"],
    ["create a login", "CREATE USER extra"],
    ["give itself more access", "GRANT ALL ON *.* TO triage_ro"],
    ["change a server setting", "SET GLOBAL max_connections = 1"],
  ])("can't %s", async (_what, sql) => {
    const before = await storedUser();

    await expect(triage.query(sql)).rejects.toThrow(DENIED);

    expect(await storedUser()).toEqual(before);
  });

  it("can't read a file on the server", async () => {
    const [rows] = await triage.query("SELECT LOAD_FILE('/etc/hostname') AS content");
    expect(rows).toEqual([{ content: null }]);
  });

  it("can't run a second statement", async () => {
    const sql = "SELECT 1; DELETE FROM users_db.User";
    const before = await storedUser();

    // MySQL refuses it from a normal client.
    await expect(triage.query(sql)).rejects.toThrow(/syntax/);

    // A client can ask for multiple statements. The login still has no right to the second.
    const multiple = await asTriage({ multipleStatements: true });
    await expect(multiple.query(sql)).rejects.toThrow(DENIED);
    await multiple.end();

    expect(await storedUser()).toEqual(before);
  });
});

describe("running the script again", () => {
  it("takes away any other access and covers tables that were added", async () => {
    await root.query("GRANT DELETE ON users_db.* TO triage_ro");
    await root.query("CREATE TABLE tasks_db.Added (id INT)");
    try {
      await expect(triage.query("SELECT * FROM tasks_db.Added")).rejects.toThrow(DENIED);

      const rerun = createLogin();

      expect(rerun.status, rerun.output).toBe(0);
      const again = await asTriage();
      await expect(again.query("SELECT * FROM tasks_db.Added")).resolves.toBeDefined();
      await expect(again.query("DELETE FROM users_db.User")).rejects.toThrow(DENIED);
      await again.end();
    } finally {
      await root.query("DROP TABLE tasks_db.Added");
    }
  });

  it.each(["it's", "back\\slash"])("refuses a password it can't quote: %s", async (password) => {
    const { status, output } = createLogin(password);

    expect(status).not.toBe(0);
    expect(output).toContain("TRIAGE_DB_PASSWORD");
    // The login that was there still works.
    await (await asTriage()).end();
  });

  it("refuses when a column it must hide is gone, because the hash may have a new name", async () => {
    await root.query("ALTER TABLE users_db.User RENAME COLUMN passwordHash TO secret");
    try {
      const { status, output } = createLogin();

      expect(status).not.toBe(0);
      expect(output).toContain("users_db.User.passwordHash");
    } finally {
      await root.query("ALTER TABLE users_db.User RENAME COLUMN secret TO passwordHash");
    }
  });
});
