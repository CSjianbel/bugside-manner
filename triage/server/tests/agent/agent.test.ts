import { query } from "@anthropic-ai/claude-agent-sdk";
import { join } from "node:path";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { createAgentInvestigator, type AgentOptions } from "../../src/agent/agent-investigator.js";
import type { CaseView, Evidence } from "../../src/contracts.js";
import type { Database } from "../../src/target/database.js";
import type { Logs } from "../../src/target/logs.js";
import { openSourceFiles } from "../../src/target/source-files.js";
import { fakeModel } from "./fake-model.js";
import {
  findings,
  finishedCase,
  openCase,
  report,
  tempDir,
  testApp,
  writeFiles,
} from "../helpers.js";

// Each test starts the real Claude process, whose first start is slow on a busy or new machine.
vi.setConfig({ testTimeout: 30_000 });

const REPORT = { calls: [{ name: "StructuredOutput", input: findings }] };
const reportWith = (changes: object) => ({
  calls: [{ name: "StructuredOutput", input: { ...findings, ...changes } }],
});
const LOOK = { calls: [{ name: "mcp__triage__app_overview", input: {} }] };

/**
 * Runs one case through the server with the real Agent SDK and a fake model.
 * The engineer's home folder and the app both hold files that must not be loaded.
 */
async function runCase(
  answer: Parameters<typeof fakeModel>[0],
  {
    message = "My order is gone",
    healthUrls = [],
    areas = [],
    ...options
  }: Partial<AgentOptions> & { message?: string; healthUrls?: string[]; areas?: string[] } = {},
) {
  const dir = tempDir();
  const files = {
    "home/.claude/CLAUDE.md": "ENGINEERS-OWN-RULES",
    "home/.claude/settings.json":
      '{ "outputStyle": "Explanatory", "env": { "FROM_SETTINGS": "1" } }',
    "home/.claude/skills/own/SKILL.md": "---\nname: own\ndescription: ENGINEERS-OWN-SKILL\n---\n",
    "app/CLAUDE.md": "APPS-OWN-RULES",
    "app/.claude/settings.json": '{ "permissions": { "allow": ["Bash"] } }',
    "app/shop/orders.ts": "export const LIMIT = 10;\n",
    "app/shop/wide.ts": `${`// ${"x".repeat(490)}\n`.repeat(300)}`,
    "private.txt": "PRIVATE-FILE",
  };
  writeFiles(dir, files);
  const model = await fakeModel(answer);
  const app = testApp({
    areas,
    investigator: createAgentInvestigator({
      app: {
        name: "Bookshop",
        description: "Sells books online.",
        services: [{ name: "shop", folder: "shop", description: "Takes orders.", calls: [] }],
        docs: [],
        healthUrls,
        areas,
        files: await openSourceFiles(join(dir, "app")),
      },
      log: pino({ level: "silent" }),
      env: {
        PATH: process.env.PATH,
        HOME: join(dir, "home"),
        ANTHROPIC_API_KEY: "made-up-key",
        ANTHROPIC_BASE_URL: model.url,
        CLAUDE_CODE_MAX_RETRIES: "0",
      },
      ...options,
    }),
  });
  const { id } = await openCase(app, { message: message.replace("$DIR", dir) });
  const finished = await finishedCase(app, id);
  return { ...finished, requests: model.requests, sent: model.requests.join("\n") };
}

/** Where each step looked, and what it says. */
const stepsOf = (view: CaseView) => view.steps.map(({ source, text }) => [source, text]);

describe("an investigation", () => {
  it("lets the agent read the code, shows each step and ends with its report", async () => {
    const answers = [
      LOOK,
      { calls: [{ name: "mcp__triage__search_code", input: { text: "limit" } }] },
      { calls: [{ name: "mcp__triage__read_file", input: { file: "shop/orders.ts" } }] },
      REPORT,
    ];
    const view = await runCase((n) => answers[n - 1]);

    expect(view.error).toBeUndefined();
    expect(view.report).toEqual(report);
    expect(stepsOf(view)).toEqual([
      ["code", "Looked at how the app is built"],
      ["code", 'Searched the code for "limit": 1 match'],
      ["code", "Read shop/orders.ts"],
      ["case", "Wrote the report"],
    ]);
    expect(view.requests[0]).toContain("My order is gone");
    expect(view.requests[3]).toContain("1: export const LIMIT = 10;");
  });

  it("tells the agent and the engineer when a file is refused, and carries on", async () => {
    const answers = [
      { calls: [{ name: "mcp__triage__read_file", input: { file: "../private.txt" } }] },
      REPORT,
    ];
    const view = await runCase((n) => answers[n - 1]);

    expect(view.status).toBe("done");
    expect(view.steps[0]!.text).toContain('"../private.txt" can\'t be read');
    expect(view.requests[1]).toContain("can't be read");
    expect(view.sent).not.toContain("PRIVATE-FILE");
  });

  it.each([
    ["read_file", { file: "shop/wide.ts" }, "2: // xxx"],
    ["search_code", { text: "xxx" }, "wide.ts:2: // xxx"],
  ])(
    "gives the agent the start of a large result from %s, not a stub",
    async (name, input, seen) => {
      // The SDK swaps a result that is too large for a file the agent can't open.
      const large = { calls: [{ name: `mcp__triage__${name}`, input }] };
      const view = await runCase((n) => (n === 1 ? large : REPORT));

      expect(view.requests[1]).toContain(seen);
      expect(view.requests[1]!.split("// xxx").length).toBeGreaterThan(40);
      expect(view.requests[1]).toMatch(/\[Only|lines 1 to/);
      expect(view.requests[1]).not.toContain("tool-results");
    },
  );

  it("records what the run used", async () => {
    const view = await runCase((n) => (n === 1 ? LOOK : REPORT));

    expect(view.usage).toMatchObject({ inputTokens: 200, outputTokens: 100 });
    expect(view.usage!.costUsd).toBeGreaterThan(0);
  });
});

describe("the report the agent is asked for", () => {
  /** The schema of the area, as the model gets it. */
  const areaSchema = (request: string) => {
    const { tools } = JSON.parse(request) as {
      tools: { name: string; input_schema: { properties: { area?: { enum: string[] } } } }[];
    };
    return tools.find(({ name }) => name === "StructuredOutput")!.input_schema.properties.area;
  };

  it("names an area from the app's own list, or other", async () => {
    const view = await runCase(() => reportWith({ area: "Orders" }), { areas: ["Orders"] });

    expect(areaSchema(view.requests[0]!)!.enum).toEqual(["Orders", "other"]);
    expect(view.report!.area).toBe("Orders");
  });

  it("has no area when the app lists none", async () => {
    const view = await runCase(() => REPORT);

    expect(areaSchema(view.requests[0]!)).toBeUndefined();
    expect(view.report).not.toHaveProperty("area");
  });
});

describe("an investigation of an app with a database", () => {
  const database: Database = {
    listColumns: async () => [
      { table: "shop_db.Order", name: "id", type: "int", nullable: false, key: "PRI" },
    ],
    query: async (sql) => {
      if (sql.includes("nickname")) throw new Error("Unknown column 'nickname'");
      return { columns: ["id", "requestId"], rows: ['[7,"req-7"]'], hasMore: false };
    },
  };
  const ask = (purpose: string, sql: string) => ({
    calls: [{ name: "mcp__triage__query_database", input: { purpose, sql } }],
  });

  it("lets the agent query it, and shows each query and its purpose, also when it fails", async () => {
    const answers = [
      { calls: [{ name: "mcp__triage__database_schema", input: {} }] },
      ask("to find the order", "SELECT id FROM shop_db.Order"),
      ask("to find the client", "SELECT nickname FROM shop_db.Order"),
      REPORT,
    ];
    const view = await runCase((n) => answers[n - 1], { database });

    expect(view.error).toBeUndefined();
    expect(stepsOf(view)).toEqual([
      ["database", "Looked at the database schema: 1 table"],
      ["database", "Queried the database to find the order: SELECT id FROM shop_db.Order (1 row)"],
      [
        "database",
        "Failed: The query to find the client failed. Unknown column 'nickname'\nThe query: SELECT nickname FROM shop_db.Order",
      ],
      ["case", "Wrote the report"],
    ]);
    expect(view.requests[1]).toContain("shop_db.Order: id int PRI");
    expect(view.requests[2]).toContain("[7,");
  });

  it("finds the queries that worked and the request IDs in their rows", async () => {
    const cited: Evidence[] = [
      { kind: "query", sql: "SELECT id FROM shop_db.Order", finding: "It is there." },
      { kind: "query", sql: "SELECT nickname FROM shop_db.Order", finding: "It has a name." },
      { kind: "request", requestId: "req-7", finding: "It made the order." },
      { kind: "request", requestId: "7", finding: "That is the order's own ID." },
    ];
    const answers = [
      ask("to find the order", "SELECT id FROM shop_db.Order"),
      ask("to find the client", "SELECT nickname FROM shop_db.Order"),
      reportWith({ evidence: cited }),
    ];
    const view = await runCase((n) => answers[n - 1], { database });

    expect(view.report!.evidence.map(({ found }) => found)).toEqual([true, false, true, false]);
  });

  it("doesn't find a request ID that the agent wrote into the query itself", async () => {
    const cited = [{ kind: "request", requestId: "req-7", finding: "It made the order." }];
    const answers = [
      ask("to find the request", "SELECT id, 'req-7' FROM shop_db.Order"),
      reportWith({ evidence: cited }),
    ];
    const view = await runCase((n) => answers[n - 1], { database });

    expect(view.report!.evidence[0]!.found).toBe(false);
  });
});

describe("an investigation of an app with logs and a health address", () => {
  const logs: Logs = {
    search: async ({ user }) => {
      if (user) throw new Error("The logs could not be read: Docker isn't running");
      return {
        lines: ['2026-03-01T10:00:00.000Z shop {"requestId":"req-1","status":500}'],
        requestIds: ["req-1"],
        total: 1,
        hiddenChecks: 0,
        searched: [{ service: "shop", lines: 9 }],
        services: ["shop"],
      };
    },
  };
  const ask = (input: object) => ({ calls: [{ name: "mcp__triage__search_logs", input }] });

  it("lets the agent search and check them, and shows each step, also when it fails", async () => {
    const answers = [
      ask({ text: "orders" }),
      ask({ user: "ada" }),
      { calls: [{ name: "mcp__triage__check_health", input: {} }] },
      REPORT,
    ];
    const healthUrls = ["http://127.0.0.1:9/ready"];
    const view = await runCase((n) => answers[n - 1], { logs, healthUrls });

    expect(view.error).toBeUndefined();
    expect(stepsOf(view)).toEqual([
      ["logs", 'Searched the logs for "orders": 1 line'],
      ["logs", "Failed: The logs could not be read: Docker isn't running"],
      ["health", "Checked the app's health: http://127.0.0.1:9/ready no answer"],
      ["case", "Wrote the report"],
    ]);
    expect(view.requests[1]).toContain("req-1");
    expect(view.requests[2]).toContain("could not be read");
    expect(view.requests[3]).toContain("Health now");
  });

  it("finds the request IDs in the lines it was shown, not the ones it searched for", async () => {
    const cited: Evidence[] = [
      { kind: "request", requestId: "req-1", finding: "It failed." },
      { kind: "request", requestId: "req-2", finding: "It failed too." },
    ];
    const answers = [ask({ requestId: "req-2" }), reportWith({ evidence: cited })];
    const view = await runCase((n) => answers[n - 1], { logs });

    expect(view.report!.evidence.map(({ found }) => found)).toEqual([true, false]);
  });
});

describe("what the agent is given", () => {
  it("has only our tools", async () => {
    const view = await runCase(() => REPORT);

    const { tools } = JSON.parse(view.requests[0]!) as { tools: { name: string }[] };
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "DeferredToolPlaceholder", // The SDK's own; it does nothing.
      "StructuredOutput", // The SDK's way to return the report.
      "mcp__triage__app_overview",
      "mcp__triage__read_file",
      "mcp__triage__search_code",
    ]);
  });

  it("doesn't get the engineer's or the app's Claude settings and CLAUDE.md files", async () => {
    const view = await runCase((n) => (n === 1 ? LOOK : REPORT));

    expect(view.status).toBe("done");
    expect(view.sent).not.toContain("ENGINEERS-OWN");
    expect(view.sent).not.toContain("APPS-OWN");
    expect(view.sent).not.toContain("Explanatory");
  });

  it("doesn't open a file because a ticket mentions it", async () => {
    // Claude Code normally replaces "@/some/file" in a prompt with the file's content.
    const view = await runCase(() => REPORT, { message: "See @$DIR/private.txt please" });

    expect(view.sent).toContain("private.txt");
    expect(view.sent).not.toContain("PRIVATE-FILE");
  });

  it("doesn't run a ticket that looks like a command", async () => {
    const view = await runCase(() => REPORT, { message: "/clear" });

    expect(view.status).toBe("done");
    expect(view.requests[0]).toContain("/clear");
  });

  it("stops before anything runs if the session has a tool it shouldn't", async () => {
    const view = await runCase(() => REPORT, {
      query: (params) => query({ ...params, options: { ...params.options, tools: ["Bash"] } }),
    });

    expect(view.status).toBe("failed");
    expect(view.error).toContain("unexpected tools: Bash");
    expect(view.steps).toEqual([]);
    expect(view.report).toBeUndefined();
  });
});

describe("limits", () => {
  const limits = { turns: 40, usd: 2, minutes: 10 };

  it("stops at the turn limit", async () => {
    const view = await runCase(() => LOOK, { limits: { ...limits, turns: 2 } });

    expect(view).toMatchObject({ status: "failed" });
    expect(view.error).toContain("limit of 2 turns");
    expect(view.usage).toBeDefined();
  });

  it("stops at the spend limit", async () => {
    const view = await runCase(() => ({ ...LOOK, inputTokens: 1_000_000 }), {
      limits: { ...limits, usd: 1 },
    });

    expect(view.status).toBe("failed");
    expect(view.error).toContain("limit of $1");
    expect(view.usage!.costUsd).toBeGreaterThan(1);
  });

  it("stops at the time limit, and still records what was used", async () => {
    // One answer, then silence.
    const view = await runCase((n) => (n === 1 ? LOOK : undefined), {
      limits: { ...limits, minutes: 0.02 },
    });

    expect(view.status).toBe("failed");
    expect(view.error).toContain("limit of 0.02 minutes");
    expect(view.usage).toMatchObject({ inputTokens: 100, outputTokens: 50 });
  });
});

describe("an investigation that can't finish", () => {
  it("fails when the agent never writes a report in the right shape", async () => {
    const half = { calls: [{ name: "StructuredOutput", input: { summary: "Half a report" } }] };
    const view = await runCase(() => half);

    expect(view.status).toBe("failed");
    expect(view.error).toContain("report in the expected shape");
    expect(view.report).toBeUndefined();
  });

  it("fails when the agent stops without a report", async () => {
    const view = await runCase(() => ({ text: "I give up." }));

    expect(view.status).toBe("failed");
    expect(view.error).toMatch(/report/);
  });

  it("says how to sign in when Claude refuses the key", async () => {
    const view = await runCase(() => ({ status: 401 }));

    expect(view.status).toBe("failed");
    expect(view.error).toContain("ANTHROPIC_API_KEY");
  });

  it("passes on any other error from Claude", async () => {
    const view = await runCase(() => ({ status: 400 }));

    expect(view.status).toBe("failed");
    expect(view.error).toContain("made-up failure");
  });
});
