import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Evidence, Findings } from "../../src/contracts.js";
import type { Sighting } from "../../src/cases/investigator.js";
import { findings, finishedCase, getCase, openCase, tempRunsDir, testApp } from "../helpers.js";

/** Runs one case whose investigator came across `saw` and hands in `changes`. */
async function reportOf(
  changes: Partial<Findings>,
  {
    saw = [],
    ...options
  }: { saw?: Sighting[]; areas?: string[]; source?: Record<string, string> } = {},
) {
  const app = testApp({
    ...options,
    investigator: async (_ticket, run) => {
      saw.forEach((sighting) => run.saw(sighting));
      return { ...findings, ...changes };
    },
  });
  const { id } = await openCase(app);
  const { report, error } = await finishedCase(app, id);
  if (!report) throw new Error(`There is no report: ${error}`);
  return report;
}

/** Whether the server found each piece of evidence. */
async function foundIn(evidence: Evidence[], options?: Parameters<typeof reportOf>[1]) {
  const report = await reportOf({ evidence }, options);
  return report.evidence.map(({ found }) => found);
}

const code = (file: string, line: number): Evidence => ({
  kind: "code",
  file,
  line,
  finding: "It stops here.",
});
const request = (requestId: string): Evidence => ({
  kind: "request",
  requestId,
  finding: "It failed.",
});
const query = (sql: string): Evidence => ({ kind: "query", sql, finding: "The row is there." });

describe("checking cited code", () => {
  it("finds a line that exists, and not one past the end or in a file that isn't there", async () => {
    const source = { "shop/orders.ts": "one\ntwo\n" };

    expect(
      await foundIn(
        [code("shop/orders.ts", 2), code("shop/orders.ts", 3), code("shop/order.ts", 1)],
        { source },
      ),
    ).toEqual([true, false, false]);
  });

  it("doesn't find a file the agent may not read", async () => {
    const source = { "shop/orders.ts": "one\n", "shop/.env": "KEY=1\n" };

    expect(await foundIn([code("shop/.env", 1), code("../shop/orders.ts", 1)], { source })).toEqual(
      [false, false],
    );
  });
});

describe("checking cited requests", () => {
  it("finds an ID that a tool came across, and no other or part of one", async () => {
    const saw = [{ requestIds: ["req-1"] }, { requestIds: ["req-23"] }];

    expect(await foundIn([request("req-1"), request("req-23"), request("req-2")], { saw })).toEqual(
      [true, true, false],
    );
  });
});

describe("checking cited queries", () => {
  const ran = "SELECT id FROM shop.Order\nWHERE state = 'on  hold' AND id IN (\n  SELECT 7\n);";

  it.each([
    [
      "laid out differently",
      "SELECT id FROM shop.Order WHERE state='on  hold' AND id IN (SELECT 7)",
      true,
    ],
    [
      "with another value",
      "SELECT id FROM shop.Order WHERE state='on hold' AND id IN (SELECT 7)",
      false,
    ],
    ["that never ran", "SELECT * FROM shop.Order", false],
  ])("looks up one %s", async (_what, sql, found) => {
    expect(await foundIn([query(sql)], { saw: [{ query: ran }] })).toEqual([found]);
  });
});

describe("how sure a report may be", () => {
  it("stays confirmed when one piece of evidence was found", async () => {
    const evidence = [code("nope.ts", 1), query("SELECT 1")];

    const report = await reportOf({ evidence }, { saw: [{ query: "SELECT 1" }] });

    expect(report.confidence).toBe("confirmed");
    expect(report.confidenceLowered).toBeUndefined();
  });

  it.each([
    ["nothing it cites was found", [code("nope.ts", 1)]],
    ["it cites nothing", []],
  ])("is lowered from confirmed to likely when %s", async (_why, evidence) => {
    const report = await reportOf({ evidence });

    expect(report).toMatchObject({ confidence: "likely", confidenceLowered: true });
  });

  it("leaves a report alone that didn't say it was confirmed", async () => {
    const report = await reportOf({ confidence: "unknown", evidence: [] });

    expect(report.confidence).toBe("unknown");
    expect(report.confidenceLowered).toBeUndefined();
  });
});

describe("the area of the app", () => {
  it.each(["Orders", "other"])("is kept when the app lists it, or is other (%s)", async (area) => {
    expect((await reportOf({ area }, { areas: ["Orders"] })).area).toBe(area);
  });

  it("is refused when the app doesn't list it", async () => {
    await expect(reportOf({ area: "Moon" }, { areas: ["Orders"] })).rejects.toThrow(
      "without a usable report",
    );
  });

  it("is left out when the app lists no areas", async () => {
    expect(await reportOf({ area: "Orders" })).not.toHaveProperty("area");
  });
});

it("still opens a report saved before it had all its parts", async () => {
  const runsDir = tempRunsDir();
  const app = testApp({ runsDir });
  const { id } = await openCase(app);
  await finishedCase(app, id);
  const old = {
    summary: "Ada can't see a task she created.",
    cause: "The list stops at 50 tasks.",
    evidence: [{ file: "src/list.ts", line: 12, finding: "Only 50 rows are read." }],
    nextSteps: ["Raise the limit"],
  };
  writeFileSync(join(runsDir, id, "report.json"), JSON.stringify(old));

  expect((await getCase(app, id)).report).toEqual({
    ...old,
    evidence: [{ kind: "code", ...old.evidence[0] }],
  });
});
