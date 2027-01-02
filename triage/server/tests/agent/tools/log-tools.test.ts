import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLogTools } from "../../../src/agent/tools/log-tools.js";
import { openLogs } from "../../../src/target/logs.js";
import { LOG_FIELDS as FIELDS, tempDir, writeFiles } from "../../helpers.js";

/** One line of a made-up app's log, a number of seconds after 10:00. */
function line(seconds: number, service: string, fields: object = {}): string {
  const time = new Date(Date.UTC(2026, 2, 1, 10, 0, seconds)).toISOString();
  return JSON.stringify({ level: "info", time, service, ...fields });
}

/** The log tools, reading a file with these lines. */
function logFile(lines: string[]) {
  const dir = tempDir();
  writeFiles(dir, { "app.log": lines.map((text) => `${text}\n`).join("") });
  return openLogs({
    source: "file",
    path: join(dir, "app.log"),
    fields: FIELDS,
    healthPaths: ["/health", "/ready"],
  });
}

/** Calls the tool the way the agent does, with unchecked input. */
const search = (logs: ReturnType<typeof openLogs>, input: object = {}) =>
  createLogTools(logs)
    .find((tool) => tool.name === "search_logs")!
    .run(input);

/** The lines of a result, without the note at the end. */
const found = (text: string) => text.split("\n").filter((row) => !row.startsWith("["));

describe("search_logs", () => {
  it("shows one request in time order across all services", async () => {
    const logs = logFile([
      line(3, "shop", { requestId: "req-1", path: "/orders", status: 502 }),
      line(4, "shop", { requestId: "req-2", path: "/orders" }),
      line(2, "stock", { requestId: "req-1", path: "/count", status: 500 }),
      line(1, "stock", { requestId: "req-1", msg: "out of memory" }),
    ]);

    const { text, step } = await search(logs, { requestId: "req-1" });

    expect(text).toBe(
      [
        '2026-03-01T10:00:01.000Z stock {"level":"info","requestId":"req-1","msg":"out of memory"}',
        '2026-03-01T10:00:02.000Z stock {"level":"info","requestId":"req-1","path":"/count","status":500}',
        '2026-03-01T10:00:03.000Z shop {"level":"info","requestId":"req-1","path":"/orders","status":502}',
        "[3 lines.]",
      ].join("\n"),
    );
    expect(step).toBe('Searched the logs for request "req-1": 3 lines');
  });

  it("passes on the request IDs of the lines it shows, also when a line is cut before its ID", async () => {
    const logs = logFile([
      line(1, "shop", { requestId: "req-1", status: 500 }),
      line(2, "shop", { msg: "x".repeat(2_000), requestId: "req-2" }),
      line(3, "shop", { msg: "after req-3" }),
      line(4, "shop", { requestId: "req-4", path: "/health", status: 200 }),
    ]);

    const { text, sighting } = await search(logs);

    expect(text).not.toContain("req-2");
    expect(sighting).toEqual({ requestIds: ["req-1", "req-2"] });
  });

  const day = [
    line(0, "shop", { requestId: "a", userId: "ada", path: "/orders", status: 200 }),
    line(60, "stock", { requestId: "b", userId: "ben", level: "warn", msg: "Nearly empty" }),
    line(120, "shop", { requestId: "c", userId: "ada", level: "error", msg: "No answer (x+)" }),
  ];

  it.each([
    ["service", { service: "stock" }, ["b"]],
    ["a service in other capitals", { service: "Stock" }, ["b"]],
    ["user", { user: "ada" }, ["a", "c"]],
    ["level, and anything worse", { level: "warn" }, ["b", "c"]],
    ["text, in any capitals and not as a pattern", { text: "no answer (X+)" }, ["c"]],
    ["start", { from: "2026-03-01T10:01:00Z" }, ["b", "c"]],
    ["end", { to: "2026-03-01T10:01:00Z" }, ["a", "b"]],
    ["a period in another time zone", { from: "2026-03-01T18:02:00+08:00" }, ["c"]],
    ["several things at once", { user: "ada", level: "error" }, ["c"]],
    ["nothing in particular", {}, ["a", "b", "c"]],
  ])("finds lines by %s", async (_what, input, expected) => {
    const { text } = await search(logFile(day), input);

    expect([...text.matchAll(/"requestId":"(\w)"/g)].map((match) => match[1])).toEqual(expected);
  });

  it("says in the case what was searched for", async () => {
    const { step } = await search(logFile(day), {
      service: "shop",
      user: "ada",
      level: "error",
      text: "answer",
      from: "2026-03-01T10:00:00Z",
      to: "2026-03-01T11:00:00Z",
    });

    expect(step).toBe(
      'Searched the logs for "answer", service "shop", user "ada", level error or worse, from 2026-03-01T10:00:00Z to 2026-03-01T11:00:00Z: 1 line',
    );
  });

  it.each([{ from: "yesterday" }, { to: "2026-03-01T10:00:00" }, { level: "loud" }, { text: " " }])(
    "refuses a value it would have to guess at: %j",
    async (input) => {
      await expect(search(logFile(day), input)).rejects.toThrow();
    },
  );

  it("understands levels written as numbers", async () => {
    const logs = logFile([
      line(1, "shop", { level: 30, msg: "fine" }),
      line(2, "shop", { level: 50, msg: "broken" }),
    ]);

    expect(found((await search(logs, { level: "warn" })).text)).toEqual([
      '2026-03-01T10:00:02.000Z shop {"level":50,"msg":"broken"}',
    ]);
  });

  it("hides health checks that passed and says so, but shows the ones that failed", async () => {
    const logs = logFile([
      line(1, "shop", { path: "/ready", status: 200 }),
      line(2, "shop", { path: "/health?deep=1", status: 200 }),
      line(3, "shop", { path: "/ready", status: 503, level: "error" }),
      line(4, "shop", { path: "/ready-meals", status: 200 }),
    ]);

    const { text } = await search(logs);

    expect(found(text).map((row) => row.slice(17, 19))).toEqual(["03", "04"]);
    expect(text).toMatch(/\[2 lines\. 2 passed health checks are hidden.*\]$/);
  });

  it("shows a failed health check even if the app logs it as harmless", async () => {
    const logs = logFile([
      line(1, "shop", { path: "/ready", status: 503 }),
      line(2, "shop", { path: "/ready", status: 200, level: undefined }),
    ]);

    const { text } = await search(logs);

    expect(found(text)).toEqual([expect.stringContaining("503")]);
    expect(text).toContain("1 passed health check is hidden");
  });

  it("finds text with quotes, which JSON writes differently", async () => {
    const logs = logFile([line(1, "shop", { msg: 'Unknown column "due"' })]);

    for (const text of ['column "due"', 'column \\"due\\"']) {
      expect(found((await search(logs, { text })).text)).toHaveLength(1);
    }
  });

  it("refuses a period that ends before it starts", async () => {
    const input = { from: "2026-03-01T11:00:00Z", to: "2026-03-01T10:00:00Z" };

    await expect(search(logFile(day), input)).rejects.toThrow(/"from" is later than "to"/);
  });

  it("shows a health check when it is asked for by its request", async () => {
    const logs = logFile([line(1, "shop", { path: "/ready", requestId: "check-1" })]);

    expect(found((await search(logs, { requestId: "check-1" })).text)).toHaveLength(1);
  });
});

describe("when nothing is found", () => {
  const logs = () =>
    logFile([line(0, "shop", { msg: "first" }), line(90, "stock", { msg: "last" })]);

  it("says how much was searched and which period that covers", async () => {
    const { text, step } = await search(logs(), { text: "refund" });

    expect(text).toBe(
      [
        "[No matching lines. This is what was searched:",
        "shop: 1 line, from 2026-03-01T10:00:00.000Z to 2026-03-01T10:00:00.000Z",
        "stock: 1 line, from 2026-03-01T10:01:30.000Z to 2026-03-01T10:01:30.000Z",
        "A service that isn't listed has no logs from then, so nothing is known about it.]",
      ].join("\n"),
    );
    expect(step).toBe('Searched the logs for "refund": 0 lines');
  });

  it("says so when there are no logs at all from that time, which proves nothing", async () => {
    const { text, step } = await search(logs(), { from: "2026-03-02T00:00:00Z", text: "refund" });

    expect(text).toMatch(/^\[There are no logs at all .*doesn't show that nothing happened/);
    expect(step).toBe('Searched the logs for "refund", from 2026-03-02T00:00:00Z: no logs there');
  });

  it("names the services that do have logs when the one asked for has none", async () => {
    const { text, step } = await search(logs(), { service: "stok" });

    expect(text).toMatch(/^\[There are no logs from service "stok".*shop, stock/);
    expect(step).toBe('Searched the logs for service "stok": no logs there');
  });

  it("fails, instead of finding nothing, when the logs can't be read", async () => {
    const missing = openLogs({
      source: "file",
      path: join(tempDir(), "gone.log"),
      fields: FIELDS,
      healthPaths: [],
    });

    await expect(search(missing)).rejects.toThrow(/^The logs could not be read: .*ENOENT/);
  });
});

describe("results that are too long", () => {
  const many = (count: number, fields: object = {}) =>
    logFile(Array.from({ length: count }, (_, i) => line(i, "shop", { n: i, ...fields })));

  it("keeps the last 100 lines, and says how to see the ones before", async () => {
    const { text, step } = await search(many(250));

    const rows = found(text);
    expect(rows).toHaveLength(100);
    expect(rows[0]).toContain('"n":150}');
    expect(rows[99]).toContain('"n":249}');
    expect(text).toMatch(/\[Cut: only the last 100 of 250 lines\. .*"to".*\]$/);
    expect(step).toContain("last 100 of 250 lines");
  });

  it("doesn't say it was cut when there are exactly 100", async () => {
    const { text } = await search(many(100));

    expect(text).toMatch(/\[100 lines\.\]$/);
  });

  it("keeps fewer lines when they are large, and cuts a very long one", async () => {
    const { text } = await search(many(100, { stack: "x".repeat(5_000) }));

    expect(text.length).toBeLessThanOrEqual(30_000);
    expect(found(text).length).toBeGreaterThan(10);
    expect(found(text).at(-1)).toMatch(/"n":99.*x \[line cut\]$/);
    expect(text).toMatch(/\[Cut: only the last \d\d of 100 lines/);
  });

  it("gets through a line that never seems to end", async () => {
    const logs = logFile([line(1, "shop", { blob: "x".repeat(3_000_000) }), line(2, "shop")]);

    expect(found((await search(logs)).text).at(-1)).toContain("10:00:02");
  });
});

it("keeps the order within one millisecond, and loses none of it when looking further back", async () => {
  const logs = logFile([
    "2026-03-01T10:00:00.123900000Z third",
    "2026-03-01T10:00:00.123100000Z first",
    "2026-03-01T10:00:00.123500000Z second",
  ]);

  const { text } = await search(logs, { to: "2026-03-01T10:00:00.123Z" });

  expect(found(text).map((row) => row.split(" ")[1])).toEqual(["first", "second", "third"]);
});

describe("lines that aren't JSON", () => {
  it("keeps a stack trace with the line it belongs to", async () => {
    const logs = logFile([
      line(5, "stock", { msg: "later" }),
      line(1, "shop", { level: "error", msg: "crashed" }),
      "Error: no stock left",
      "    at count (stock.ts:12)",
    ]);

    const { text } = await search(logs, { to: "2026-03-01T10:00:02Z" });

    expect(found(text)).toEqual([
      '2026-03-01T10:00:01.000Z shop {"level":"error","msg":"crashed"}',
      "2026-03-01T10:00:01.000Z shop Error: no stock left",
      "2026-03-01T10:00:01.000Z shop     at count (stock.ts:12)",
    ]);
  });

  it("doesn't give a JSON line the service or time of the line before it", async () => {
    const logs = logFile([
      line(1, "shop"),
      '{"msg":"whose?","time":"2026-03-01T10:00:02Z"}',
      '{"msg":"when?","service":"stock","time":"01/03 around ten"}',
    ]);

    expect(found((await search(logs, { text: "?" })).text)).toEqual([
      '(no time) stock {"msg":"when?","time":"01/03 around ten"}',
      '2026-03-01T10:00:02.000Z {"msg":"whose?"}',
    ]);
  });

  it("keeps a time without a time zone visible, because it had to be guessed", async () => {
    const { text } = await search(logFile(['{"time":"2026-03-01 10:00:02","msg":"hello"}']));

    expect(text).toMatch(/^2026-\S+Z \{"time":"2026-03-01 10:00:02","msg":"hello"\}/);
  });

  it("reads the time at the start of a line", async () => {
    const logs = logFile(["2026-03-01T10:00:09.5Z GET /orders 200", "2026-03-01 is a date"]);

    const { text } = await search(logs, { from: "2026-03-01T10:00:09Z", text: "orders" });

    expect(found(text)).toEqual(["2026-03-01T10:00:09.500Z GET /orders 200"]);
  });

  it("shows lines without any time, unless a period is asked for", async () => {
    const logs = logFile(["Starting up", "null", "[1]"]);

    expect((await search(logs)).text).toBe(
      "(no time) Starting up\n(no time) null\n(no time) [1]\n[3 lines.]",
    );
    expect((await search(logs, { from: "2026-03-01T10:00:00Z" })).text).toMatch(/^\[There are no/);
  });

  it("removes color codes, which would only get in the way", async () => {
    const { text } = await search(logFile(["\u001b[31mfailed\u001b[0m"]), { text: "failed" });

    expect(found(text)).toEqual(["(no time) failed"]);
  });
});

it.each([
  ["milliseconds", 1772359201000],
  ["seconds", 1772359201],
])("finds fields that are nested, and times written as %s", async (_what, at) => {
  const dir = tempDir();
  const text = JSON.stringify({ level: 30, at, app: "shop", req: { id: "req-9" } });
  writeFiles(dir, { "app.log": text });
  const logs = openLogs({
    source: "file",
    path: join(dir, "app.log"),
    fields: { ...FIELDS, time: "at", service: "app", requestId: "req.id" },
    healthPaths: [],
  });

  const { text: shown, sighting } = await search(logs, { requestId: "req-9" });
  expect(found(shown)).toEqual(['2026-03-01T10:00:01.000Z shop {"level":30,"req":{"id":"req-9"}}']);
  expect(sighting).toEqual({ requestIds: ["req-9"] });
});
