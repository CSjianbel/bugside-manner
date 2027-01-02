import { z } from "zod";
import { count, defineTool, MAX_RESULT_LENGTH, type AgentTool } from "./agent-tool.js";
import type { Column, Database } from "../../target/database.js";

/** What reading starts with. The login is the real limit; this only explains it sooner. */
const READS = /^[\s(]*(select|with|show|describe|desc|explain)\b/i;
/** Even a login that can only read may do this, and the app would have to wait. */
const LOCKS = /\bfor\s+(share|update)\b|\block\s+in\s+share\s+mode\b/i;

/** The tools for looking up an app's records. */
export function createDatabaseTools(database: Database): AgentTool[] {
  return [
    defineTool({
      name: "database_schema",
      source: "database",
      description:
        "Lists the database tables with their columns, types and keys. Look here before you write a query. Columns you may not read, such as password hashes, aren't listed.",
      input: {
        table: z.string().trim().min(1).optional().describe("Only tables with this in their name."),
      },
      async run({ table: wanted }) {
        const tables = new Map<string, Column[]>();
        for (const column of await database.listColumns()) {
          if (wanted && !column.table.toLowerCase().includes(wanted.toLowerCase())) continue;
          tables.set(column.table, [...(tables.get(column.table) ?? []), column]);
        }
        const what = wanted ? ` for "${wanted}"` : "";
        if (tables.size === 0) throw new Error(`There is no table to read${what}.`);
        return {
          text: describeTables(tables),
          step: `Looked at the database schema${what}: ${count(tables.size, "table")}`,
        };
      },
    }),

    defineTool({
      name: "query_database",
      source: "database",
      description:
        "Runs one SELECT on the app's MySQL database and returns the columns, then one JSON array per row. Name tables as schema.Table. Name the columns you need, because * fails on a table with a column you may not read. Large results are cut, so filter, and count with COUNT(*). Dates and times are shown as stored.",
      input: {
        purpose: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('Why you run it, starting with "to", such as "to find the client\'s account".'),
        sql: z.string().trim().min(1).max(5_000),
      },
      async run({ purpose, sql }) {
        const { columns, rows, hasMore } = await runQuery(database, sql).catch((err: Error) => {
          // The case shows the error as the step, so it has to name the query too.
          throw new Error(`The query ${purpose} failed. ${err.message}\nThe query: ${sql}`, {
            cause: err,
          });
        });
        const found = count(rows.length, "row");
        const ending = hasMore
          ? `[Cut: only the first ${found}, there are more. Filter, or count them.]`
          : `[${found}]`;
        return {
          text: [JSON.stringify(columns), ...rows, ending].join("\n"),
          step: `Queried the database ${purpose}: ${sql} (${hasMore ? "first " : ""}${found})`,
          sighting: { query: sql, requestIds: textsIn(rows, sql) },
        };
      },
    }),
  ];
}

async function runQuery(database: Database, sql: string) {
  if (!READS.test(sql)) {
    throw new Error(
      "Only one SELECT, WITH, SHOW, DESCRIBE or EXPLAIN can run, with nothing before it.",
    );
  }
  if (LOCKS.test(sql)) throw new Error("A query can't lock rows, because the app may need them.");
  return database.query(sql);
}

/**
 * Every text in the rows, because any column can hold a request ID. Leaves out
 * what the query itself says: `SELECT 'x'` doesn't show that there is an x.
 */
function textsIn(rows: string[], sql: string): string[] {
  const values = rows.flatMap((row) => JSON.parse(row) as unknown[]);
  return values.filter((value) => typeof value === "string").filter((text) => !sql.includes(text));
}

/** Every table with its columns, or only the table names if that would be too long. */
function describeTables(tables: Map<string, Column[]>): string {
  const full = [...tables].map(([table, columns]) => {
    const list = columns.map(({ name, type, nullable, key }) =>
      [name, type, nullable && "null", key].filter(Boolean).join(" "),
    );
    return `${table}: ${list.join(", ")}`;
  });
  const text = full.join("\n");
  // One table can't be made smaller by listing names.
  if (text.length <= MAX_RESULT_LENGTH || tables.size === 1) return text;
  return [
    ...[...tables].map(([table, columns]) => `${table} (${count(columns.length, "column")})`),
    "[Too long to show the columns. Ask for one table.]",
  ].join("\n");
}
