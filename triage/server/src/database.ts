import { createConnection, type Connection } from "mysql2";
import type { DatabaseConfig } from "./app-config.js";
import { MAX_RESULT_LENGTH } from "./agent-tool.js";

const MAX_ROWS = 100;
const MAX_VALUE_LENGTH = 500;
/** For all rows in one result. The rest is for the column names and what was left out. */
const MAX_SHOWN_LENGTH = MAX_RESULT_LENGTH - 5_000;
const MAX_SECONDS = 10;
const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

export type QueryResult = {
  columns: string[];
  /** One JSON array per row, so no value can look like the next row. */
  rows: string[];
  /** There were more rows than the limits allow. */
  hasMore: boolean;
};

export type Column = { table: string; name: string; type: string; nullable: boolean; key: string };

export type Database = {
  /** Every column the login can read in the app's schemas. */
  listColumns(): Promise<Column[]>;
  /** Runs one statement and stops reading at the limits. */
  query(sql: string): Promise<QueryResult>;
};

/**
 * The app's database, through a login that must only be able to read: that is
 * the real limit, and nothing here replaces it.
 *
 * Each call has its own connection, so nothing one query sets or locks is left
 * for the next. Throws if the variable with the connection URL isn't usable.
 */
export function openDatabase(
  { urlVariable, schemas }: DatabaseConfig,
  env: NodeJS.ProcessEnv,
  seconds = MAX_SECONDS,
): Database {
  const options = readUrl(urlVariable, env[urlVariable]);

  /** Connects, does the work within the time limit, and leaves nothing running. */
  async function use<T>(work: (connection: Connection) => Promise<T>): Promise<T> {
    const connection = await connect();
    let timer: NodeJS.Timeout | undefined;
    const timeUp = new Promise<never>((_resolve, reject) => {
      const error = new Error(`It was stopped after ${seconds} seconds. Ask for less at once.`);
      timer = setTimeout(() => reject(error), seconds * 1000);
    });
    try {
      return await Promise.race([work(connection), timeUp]);
    } finally {
      clearTimeout(timer);
      await stopQuery(connection.threadId);
      connection.destroy();
    }
  }

  async function connect(): Promise<Connection> {
    const connection = createConnection({ ...options, connectTimeout: seconds * 1000 });
    // Without a listener, a connection that breaks would end the whole server.
    connection.on("error", () => {});
    try {
      // Every MySQL login may change its own password. A read-only session may not.
      await connection.promise().query("SET SESSION TRANSACTION READ ONLY");
      return connection;
    } catch (err) {
      connection.destroy();
      const { code, message } = err as NodeJS.ErrnoException;
      throw new Error(`The database could not be reached: ${message || code}`, { cause: err });
    }
  }

  /** MySQL doesn't notice that a client has gone until it has rows to send. */
  async function stopQuery(threadId: number) {
    const connection = await connect().catch(() => undefined);
    // It fails if the query had ended, which is just as good.
    await connection
      ?.promise()
      .query(`KILL ${threadId}`)
      .catch(() => {});
    connection?.destroy();
  }

  return {
    listColumns: () =>
      use(async (connection) => {
        const [rows] = await connection.promise().query(
          `SELECT CONCAT(TABLE_SCHEMA, '.', TABLE_NAME), COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY
           FROM information_schema.COLUMNS WHERE TABLE_SCHEMA IN (?)
           ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION`,
          [schemas],
        );
        return (rows as string[][]).map(([table, name, type, nullable, key]) => ({
          table: table!,
          name: name!,
          type: type!,
          nullable: nullable === "YES",
          key: key!,
        }));
      }),

    query: (sql) => use((connection) => readRows(connection, sql)),
  };
}

/** Reads row by row, so a huge result is never held in memory. */
async function readRows(connection: Connection, sql: string): Promise<QueryResult> {
  let columns: string[] = [];
  const rows: string[] = [];
  let length = 0;
  const stream = connection
    .query(sql)
    .on("fields", (fields: { name: string }[]) => (columns = fields.map(({ name }) => name)))
    .stream({ highWaterMark: 1 });
  for await (const values of stream) {
    const row = JSON.stringify((values as unknown[]).map(showValue));
    length += row.length + 1;
    // The first row is always shown, however long it is.
    if (rows.length === MAX_ROWS || (rows.length > 0 && length > MAX_SHOWN_LENGTH)) {
      return { columns, rows, hasMore: true };
    }
    rows.push(row);
  }
  return { columns, rows, hasMore: false };
}

function showValue(value: unknown): unknown {
  const shown = Buffer.isBuffer(value) ? `0x${value.toString("hex")}` : value;
  const text = typeof shown === "string" ? shown : JSON.stringify(shown);
  if (text.length <= MAX_VALUE_LENGTH) return shown;
  return `${text.slice(0, MAX_VALUE_LENGTH)} [cut, ${text.length} characters]`;
}

/** Only the address and the login are taken from the URL, so it can't switch anything else on. */
function readUrl(variable: string, value: string | undefined) {
  const url = value && URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol !== "mysql:") {
    // The value may hold a password, so it isn't shown.
    throw new Error(
      `Set ${variable} to the URL of the app's database, with a login that can only read: mysql://user:password@host:port`,
    );
  }
  const isLocal = LOOPBACK.includes(url.hostname);
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    // Off this computer, the password and the data only travel encrypted.
    ...(isLocal ? { allowPublicKeyRetrieval: true } : { ssl: {} }),
    // Values as they are stored: no time zones applied, no digits lost.
    dateStrings: true,
    supportBigNumbers: true,
    rowsAsArray: true,
  };
}
