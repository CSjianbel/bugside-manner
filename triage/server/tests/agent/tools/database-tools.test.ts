import { createConnection, type Connection } from "mysql2/promise";
import { connect, createServer, type AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { createDatabaseTools } from "../../../src/agent/tools/database-tools.js";
import { openDatabase } from "../../../src/target/database.js";

/** `npm run with-test-db` starts this MySQL and says where it is. */
const { TEST_DB_HOST, TEST_DB_PORT } = process.env;
const ADDRESS = `${TEST_DB_HOST}:${TEST_DB_PORT}`;
const SCHEMA = "bookshop_db";
const URL_VARIABLE = "BOOKSHOP_DB";
const READER = `mysql://bookshop_ro:reader_pw@${ADDRESS}`;

let root: Connection;

beforeAll(async () => {
  if (!TEST_DB_HOST) {
    throw new Error("These tests need a database. Run them with `npm run test:triage`.");
  }
  root = await createConnection({
    uri: `mysql://root:root_dev_pw@${ADDRESS}`,
    allowPublicKeyRetrieval: true,
    multipleStatements: true,
  });
  await root.query(`
    DROP DATABASE IF EXISTS ${SCHEMA};
    CREATE DATABASE ${SCHEMA};
    USE ${SCHEMA};
    CREATE TABLE Reader (id INT PRIMARY KEY, email VARCHAR(255) UNIQUE, pin VARCHAR(20), joined DATETIME(3) NOT NULL);
    INSERT INTO Reader VALUES
      (1, 'ada@example.test', 'SECRET-PIN', '2026-03-01 23:30:00.120'),
      (2, 'ben@example.test', 'SECRET-PIN', '2026-03-02 08:00:00.000');
    CREATE TABLE Book (id BIGINT PRIMARY KEY, title TEXT, price DECIMAL(6,2), details JSON, cover VARBINARY(8));
    INSERT INTO Book VALUES
      (9007199254740993, 'Line one\\nline two', 12.50, '{"pages": 320}', x'CAFE'),
      (2, REPEAT('x', 2000), NULL, NULL, NULL);
    CREATE TABLE Number (n INT PRIMARY KEY);
    SET SESSION cte_max_recursion_depth = 5000;
    INSERT INTO Number WITH RECURSIVE s AS (SELECT 1 AS n UNION ALL SELECT n + 1 FROM s WHERE n < 5000) SELECT n FROM s;
    CREATE USER IF NOT EXISTS bookshop_ro IDENTIFIED BY 'reader_pw';
    GRANT SELECT (id, email, joined) ON ${SCHEMA}.Reader TO bookshop_ro;
    GRANT SELECT ON ${SCHEMA}.Book TO bookshop_ro;
    GRANT SELECT ON ${SCHEMA}.Number TO bookshop_ro;
  `);
});

afterAll(async () => {
  await root?.query(`DROP DATABASE IF EXISTS ${SCHEMA}; DROP USER IF EXISTS bookshop_ro`);
  await root?.end();
});

function open(url = READER, seconds?: number) {
  const config = { urlVariable: URL_VARIABLE, schemas: [SCHEMA] };
  return openDatabase(config, { [URL_VARIABLE]: url }, seconds);
}

/** A database that stops answering once it is sent a certain text. Returns the URL to use. */
async function goesSilentAt(text: string): Promise<string> {
  const server = createServer((client) => {
    const upstream = connect(Number(TEST_DB_PORT), TEST_DB_HOST);
    let silent = false;
    client.on("data", (data) => {
      silent ||= data.includes(text);
      if (!silent) upstream.write(data);
    });
    upstream.on("data", (data) => client.write(data));
    client.on("error", () => {}).on("close", () => upstream.destroy());
    upstream.on("error", () => {}).on("close", () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  return READER.replace(ADDRESS, `127.0.0.1:${(server.address() as AddressInfo).port}`);
}

/** Calls a tool the way the agent does, by name with unchecked input. */
function call(name: string, input: object, database = open()) {
  return createDatabaseTools(database)
    .find((tool) => tool.name === name)!
    .run(input);
}

const query = (sql: string, database?: ReturnType<typeof open>) =>
  call("query_database", { purpose: "to look around", sql }, database);

describe("database_schema", () => {
  it("lists tables with their columns, types and keys, but not what the login can't read", async () => {
    const { text, step } = await call("database_schema", {});

    expect(text).toContain(
      "bookshop_db.Reader: id int PRI, email varchar(255) null UNI, joined datetime(3)",
    );
    expect(text).toContain("bookshop_db.Book: id bigint PRI, title text null");
    expect(text).not.toContain("pin");
    expect(step).toBe("Looked at the database schema: 3 tables");
  });

  it("can show only the tables with a text in their name", async () => {
    const { text, step } = await call("database_schema", { table: "read" });

    expect(text).toContain("bookshop_db.Reader");
    expect(text).not.toContain("bookshop_db.Book");
    expect(step).toBe('Looked at the database schema for "read": 1 table');
  });

  it("says so when no table matches", async () => {
    await expect(call("database_schema", { table: "invoice" })).rejects.toThrow(
      /no table.*"invoice"/i,
    );
  });

  it("lists only table names when the columns would be too long, and says how to see them", async () => {
    const columns = Array.from({ length: 200 }, (_, i) => `a_rather_long_column_name_${i} INT`);
    const names = Array.from({ length: 5 }, (_, i) => `${SCHEMA}.Wide${i}`);
    for (const name of names) {
      await root.query(`CREATE TABLE ${name} (${columns.join(", ")})`);
      await root.query(`GRANT SELECT ON ${name} TO bookshop_ro`);
    }
    try {
      const all = await call("database_schema", {});
      expect(all.text).toContain("bookshop_db.Wide4 (200 columns)");
      expect(all.text).not.toContain("a_rather_long_column_name_1 ");
      expect(all.text).toMatch(/\[.*Ask for.*table.*\]$/);

      const one = await call("database_schema", { table: "Wide4" });
      expect(one.text).toContain("a_rather_long_column_name_199 int");
    } finally {
      await root.query(`DROP TABLE ${names.join(", ")}`);
    }
  });
});

describe("query_database", () => {
  it("returns the columns and one line per row", async () => {
    const { text } = await query("SELECT id, email FROM bookshop_db.Reader ORDER BY id");

    expect(text).toBe('["id","email"]\n[1,"ada@example.test"]\n[2,"ben@example.test"]\n[2 rows]');
  });

  it("shows the query and its purpose in the case steps", async () => {
    const { step } = await call("query_database", {
      purpose: "to find the client's account",
      sql: "SELECT id FROM bookshop_db.Reader WHERE id = 1",
    });

    expect(step).toBe(
      "Queried the database to find the client's account: SELECT id FROM bookshop_db.Reader WHERE id = 1 (1 row)",
    );
  });

  it("shows values exactly as they are stored", async () => {
    const readers = await query("SELECT joined FROM bookshop_db.Reader WHERE id = 1");
    expect(readers.text).toContain('["2026-03-01 23:30:00.120"]');

    const books = await query(
      "SELECT id, title, price, details, cover FROM bookshop_db.Book WHERE id > 2",
    );
    // An id too large for JavaScript keeps its last digit, and a line break can't fake a row.
    expect(books.text).toContain(
      '["9007199254740993","Line one\\nline two","12.50",{"pages":320},"0xcafe"]',
    );
  });

  it("keeps both columns when a join has two with one name", async () => {
    const { text } = await query(
      "SELECT r.id, b.id FROM bookshop_db.Reader r JOIN bookshop_db.Book b ON b.id = 2 WHERE r.id = 1",
    );

    expect(text).toContain('["id","id"]\n[1,2]');
  });

  it("tells no rows apart from a failure", async () => {
    const { text, step } = await query("SELECT id FROM bookshop_db.Reader WHERE id = 99");

    expect(text).toBe('["id"]\n[0 rows]');
    expect(step).toContain("(0 rows)");
  });

  it("stops at 100 rows and says there are more", async () => {
    const { text, step } = await query("SELECT n FROM bookshop_db.Number ORDER BY n");

    const lines = text.split("\n");
    expect(lines).toHaveLength(102);
    expect(lines[100]).toBe("[100]");
    expect(lines[101]).toMatch(/^\[Cut: only the first 100 rows.*\]$/);
    expect(step).toContain("(first 100 rows)");
  });

  it("doesn't say there are more when there are exactly 100", async () => {
    const { text } = await query("SELECT n FROM bookshop_db.Number WHERE n <= 100");

    expect(text).toMatch(/\[100 rows\]$/);
  });

  it("cuts a long value and says so", async () => {
    const { text } = await query("SELECT title, id FROM bookshop_db.Book WHERE id = 2");

    expect(text).toContain(`"${"x".repeat(500)} [cut, 2000 characters]",2]`);
  });

  it("stops early when the rows are large, and says so", async () => {
    const wide = Array.from({ length: 10 }, (_, i) => `REPEAT('y', 490) AS c${i}`).join(", ");
    const { text } = await query(`SELECT n, ${wide} FROM bookshop_db.Number ORDER BY n`);

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(text).toMatch(/\n\[Cut: only the first [3-6] rows.*\]$/);
  });

  it("stops a slow query, also on the server", async () => {
    // The hint asks MySQL for more time than we give it.
    const slow =
      "SELECT /*+ MAX_EXECUTION_TIME(60000) */ SUM(SQRT(a.n * b.n + c.n)) FROM bookshop_db.Number a, bookshop_db.Number b, bookshop_db.Number c";

    await expect(query(slow, open(READER, 0.5))).rejects.toThrow(/No answer within 0.5 seconds/);

    // MySQL takes a moment to end a query it was told to end.
    await vi.waitFor(async () => {
      const [running] = await root.query(
        "SELECT ID FROM information_schema.PROCESSLIST WHERE USER = 'bookshop_ro'",
      );
      expect(running).toEqual([]);
    });
  });

  it("stops at a value too large to hold, instead of reading it all", async () => {
    const huge = Array.from({ length: 4 }, (_, i) => `REPEAT('a', 20000000) AS c${i}`).join(", ");

    await expect(query(`SELECT ${huge}`)).rejects.toThrow(/too large/);
  });

  it("says so at once when the connection is lost during a query", async () => {
    const running = query("SELECT SLEEP(8), 'lost'");
    const lost = expect(running).rejects.toThrow(/connection/i);
    await vi.waitFor(async () => {
      const [rows] = await root.query(
        "SELECT ID FROM information_schema.PROCESSLIST WHERE USER = 'bookshop_ro' AND INFO LIKE '%lost%'",
      );
      await root.query(`KILL ${(rows as { ID: number }[])[0]!.ID}`);
    });

    await lost;
    await expect(running).rejects.not.toThrow(/No answer/);
  });

  it("explains at once that a query has to return rows", async () => {
    await expect(query("SELECT 1 INTO @a")).rejects.toThrow(/INTO/);
  });

  it.each(["FOR SHARE", "for update", "LOCK IN SHARE MODE"])(
    "refuses to lock rows the app may need: %s",
    async (lock) => {
      await expect(query(`SELECT id FROM bookshop_db.Book ${lock}`)).rejects.toThrow(/lock/i);
    },
  );

  it("keeps the purpose and the query in the error when a query fails", async () => {
    const failing = call("query_database", {
      purpose: "to find the client's account",
      sql: "SELECT nickname FROM bookshop_db.Book",
    });

    // The case shows this message as the step.
    await expect(failing).rejects.toThrow(/Unknown column 'nickname'/);
    await expect(failing).rejects.toThrow("to find the client's account");
    await expect(failing).rejects.toThrow("SELECT nickname FROM bookshop_db.Book");
  });

  it.each([
    "UPDATE bookshop_db.Reader SET email = NULL",
    "/*!80000 DELETE FROM bookshop_db.Reader */",
    "SET PASSWORD = 'other'",
    "CALL bookshop_db.anything()",
  ])("explains what it can run instead of trying: %s", async (sql) => {
    await expect(query(sql)).rejects.toThrow(/Only .*SELECT/);
  });

  it("can't get past the login with something that starts like a read", async () => {
    await expect(query("WITH a AS (SELECT 1) DELETE FROM bookshop_db.Reader")).rejects.toThrow(
      /denied/,
    );
    await expect(query("SELECT 1; DELETE FROM bookshop_db.Reader")).rejects.toThrow(/syntax/);
    await expect(query("SELECT pin FROM bookshop_db.Reader")).rejects.toThrow(/denied/);
  });

  it.each([{ sql: "SELECT 1" }, { purpose: "", sql: "SELECT 1" }, { purpose: "to look" }])(
    "needs a purpose and a query: %j",
    async (input) => {
      await expect(call("query_database", input)).rejects.toThrow();
    },
  );
});

describe("the connection", () => {
  it("can't change the login's own password, which MySQL allows every login", async () => {
    // Past the tool's check on purpose.
    await expect(open().query("ALTER USER USER() IDENTIFIED BY 'other'")).rejects.toThrow(
      /READ ONLY/,
    );
  });

  it("says when the database can't be reached, and never shows the password", async () => {
    const error = await query("SELECT 1", open("mysql://bookshop_ro:reader_pw@127.0.0.1:1")).catch(
      (err: Error) => err,
    );

    expect((error as Error).message).toMatch(/could not be reached.*ECONNREFUSED/);
    expect((error as Error).message).not.toContain("reader_pw");
  });

  it("gives up on a database that accepts the login and then goes silent", async () => {
    const url = await goesSilentAt("READ ONLY");

    await expect(query("SELECT 1", open(url, 0.5))).rejects.toThrow(
      /could not be reached.*0.5 seconds/,
    );
  });

  it("still returns the result when the clean-up gets no answer", async () => {
    const url = await goesSilentAt("KILL");

    expect((await query("SELECT 1", open(url, 0.5))).text).toContain("[1]");
  });

  it("says when the login is refused", async () => {
    const database = open(`mysql://bookshop_ro:wrong@${ADDRESS}`);

    await expect(query("SELECT 1", database)).rejects.toThrow(/could not be reached.*denied/);
  });

  it.each([
    ["isn't set", undefined],
    ["is empty", ""],
    ["isn't a URL", "hunter2"],
    ["is for another kind of database", "postgres://reader:hunter2@127.0.0.1"],
  ])("names the variable, but not its value, when it %s", (_what, value) => {
    const config = { urlVariable: URL_VARIABLE, schemas: [SCHEMA] };
    const opening = () => openDatabase(config, { [URL_VARIABLE]: value });

    expect(opening).toThrow(URL_VARIABLE);
    expect(opening).not.toThrow(/hunter2/);
  });
});
