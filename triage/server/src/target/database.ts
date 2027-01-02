import { createConnection, type Connection } from "mysql2";
import type { DatabaseConfig } from "./app-config.js";
import { MAX_SHOWN_LENGTH } from "../agent/tools/agent-tool.js";

const MAX_ROWS = 100;
const MAX_VALUE_LENGTH = 500;
/** What one call may receive from MySQL before anything is cut. */
const MAX_BYTES = 20_000_000;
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

  /**
   * Does the work on a connection of its own. Ends with an error when the time
   * is up or the connection breaks, whatever the work is waiting for.
   */
  async function onConnection<T>(work: (connection: Connection) => Promise<T>): Promise<T> {
    const connection = createConnection(options);
    let timer: NodeJS.Timeout | undefined;
    const failed = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`No answer within ${seconds} seconds.`)),
        seconds * 1000,
      );
      // Without a listener, a connection that breaks would end the whole server.
      connection.on("error", reject);
    });
    try {
      return await Promise.race([work(connection), failed]);
    } finally {
      clearTimeout(timer);
      connection.destroy();
    }
  }

  /** Does the work in a read-only session, and leaves nothing running on the server. */
  async function use<T>(work: (connection: Connection) => Promise<T>): Promise<T> {
    let session: number | undefined;
    try {
      return await onConnection(async (connection) => {
        // Every MySQL login may change its own password. A read-only session may not.
        await connection.promise().query("SET SESSION TRANSACTION READ ONLY");
        session = connection.threadId;
        return Promise.race([work(connection), tooMuchData(connection)]);
      });
    } catch (err) {
      if (session) throw err;
      const { code, message } = err as NodeJS.ErrnoException;
      throw new Error(`The database could not be reached: ${message || code}`, { cause: err });
    } finally {
      if (session) await endSession(session);
    }
  }

  /**
   * MySQL doesn't notice that a client has gone until it has rows to send, so a
   * slow query would run on. If the session has already ended this fails, which
   * is just as good.
   */
  const endSession = (id: number) =>
    onConnection((connection) => connection.promise().query(`KILL ${id}`)).catch(() => {});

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

/** Rejects once a connection has received too much. A single row can be gigabytes. */
function tooMuchData(connection: Connection): Promise<never> {
  // The driver has this, but its types leave it out.
  const { stream } = connection as unknown as { stream: NodeJS.ReadableStream };
  return new Promise((_resolve, reject) => {
    let received = 0;
    stream.on("data", (data: Buffer) => {
      received += data.length;
      if (received > MAX_BYTES) reject(new Error("The result is too large. Select less of it."));
    });
  });
}

/** Reads row by row and stops at the limits, so later rows are never read. */
async function readRows(connection: Connection, sql: string): Promise<QueryResult> {
  let columns: string[] = [];
  const rows: string[] = [];
  let length = 0;
  const stream = connection
    .query(sql)
    .on("fields", (fields?: { name: string }[]) => {
      columns = fields?.map(({ name }) => name) ?? [];
    })
    .stream({ highWaterMark: 1 });
  for await (const values of stream) {
    if (!Array.isArray(values)) throw new Error("It returned no rows to read. Leave out INTO.");
    const row = JSON.stringify(values.map(showValue));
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
