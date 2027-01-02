import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Findings } from "../../src/contracts.js";
import type { Investigator } from "../../src/cases/investigator.js";
import {
  findings,
  finishedCase,
  getCase,
  openCase,
  report,
  tempRunsDir,
  testApp,
} from "../helpers.js";

/** Fails on its first run and reports on the second. */
function failsOnce(): Investigator {
  let runs = 0;
  return async (_ticket, { step }) => {
    runs += 1;
    await step(`Run ${runs}`, "case");
    if (runs === 1) throw new Error("The model is overloaded.");
    return findings;
  };
}

describe("a run that fails", () => {
  it("keeps the steps and says what went wrong", async () => {
    const app = testApp({ investigator: failsOnce() });

    const { id } = await openCase(app);
    const failed = await finishedCase(app, id);

    expect(failed).toMatchObject({ status: "failed", error: "The model is overloaded." });
    expect(failed.steps.map((s) => s.text)).toEqual(["Run 1"]);
    expect(failed.finishedAt).toBeDefined();
    expect(failed.report).toBeUndefined();
  });

  it("fails when the investigator throws before its first await", async () => {
    const app = testApp({
      investigator: () => {
        throw new Error("No API key is set.");
      },
    });

    const { id } = await openCase(app);

    expect(await finishedCase(app, id)).toMatchObject({
      status: "failed",
      error: "No API key is set.",
    });
  });

  it("fails when the report is not in the expected shape", async () => {
    const app = testApp({ investigator: async () => ({ summary: "Half a report" }) as Findings });

    const { id } = await openCase(app);

    const failed = await finishedCase(app, id);
    expect(failed).toMatchObject({
      status: "failed",
      error: "The investigation ended without a usable report.",
    });
    expect(failed.report).toBeUndefined();
  });

  it("shows a run the server didn't survive as failed", async () => {
    const runsDir = tempRunsDir();
    const { id } = await openCase(testApp({ runsDir, investigator: () => new Promise(() => {}) }));

    const afterRestart = testApp({ runsDir });

    expect(await getCase(afterRestart, id)).toMatchObject({
      status: "failed",
      error: "This run was cut short: the triage server stopped or couldn't save the result.",
    });
    await request(afterRestart).post(`/api/cases/${id}/retry`).expect(200);
    expect((await finishedCase(afterRestart, id)).status).toBe("done");
  });
});

describe("trouble with the disk", () => {
  it("still opens and retries a case whose last step was only half written", async () => {
    const runsDir = tempRunsDir();
    const app = testApp({ runsDir, investigator: failsOnce() });
    const { id } = await openCase(app);
    await finishedCase(app, id);
    appendFileSync(join(runsDir, id, "steps.jsonl"), '{"at":"2026-12-');

    expect((await getCase(app, id)).steps.map((s) => s.text)).toEqual(["Run 1"]);
    await request(app).post(`/api/cases/${id}/retry`).expect(200);
    expect((await finishedCase(app, id)).status).toBe("done");
  });

  it("calls a run failed, not done, when its result can't be saved", async () => {
    const runsDir = tempRunsDir();
    const app = testApp({
      runsDir,
      investigator: async () => {
        // A folder where the case file is written first makes that write fail.
        mkdirSync(join(runsDir, readdirSync(runsDir)[0]!, "case.json.tmp"));
        return findings;
      },
    });
    const { id } = await openCase(app);

    const failed = await finishedCase(app, id);

    expect(failed.status).toBe("failed");
    expect(failed.report).toBeUndefined();
  });
});

describe("retrying", () => {
  it("ignores a late step from the run that failed", async () => {
    const runsDir = tempRunsDir();
    let lateStep!: () => Promise<void>;
    let runs = 0;
    const app = testApp({
      runsDir,
      investigator: async (_ticket, { step }) => {
        runs += 1;
        if (runs === 1) {
          lateStep = () => step("Too late", "case");
          throw new Error("Timed out");
        }
        await lateStep();
        await step("Run 2", "case");
        return findings;
      },
    });
    const { id } = await openCase(app);
    await finishedCase(app, id);

    await request(app).post(`/api/cases/${id}/retry`).expect(200);

    await finishedCase(app, id);
    const saved = await getCase(testApp({ runsDir }), id);
    expect(saved.steps.map((s) => s.text)).toEqual(["Run 2"]);
  });

  it("runs the same ticket again, starting from a clean slate", async () => {
    const runsDir = tempRunsDir();
    const app = testApp({ runsDir, investigator: failsOnce() });
    const { id, ticket, createdAt } = await openCase(app);
    await finishedCase(app, id);

    const res = await request(app).post(`/api/cases/${id}/retry`).expect(200);

    expect(res.body).toMatchObject({ id, ticket, createdAt, status: "running", steps: [] });
    expect(res.body.error).toBeUndefined();
    expect(res.body.finishedAt).toBeUndefined();
    const retried = await finishedCase(app, id);
    expect(retried).toMatchObject({ status: "done", report });
    expect(retried.steps.map((s) => s.text)).toEqual(["Run 2"]);
    expect(await getCase(testApp({ runsDir }), id)).toEqual(retried);
  });

  it("is refused while the case is running or already has a report", async () => {
    const stuck = testApp({ investigator: () => new Promise(() => {}) });
    const running = await openCase(stuck);
    const res = await request(stuck).post(`/api/cases/${running.id}/retry`).expect(409);
    expect(res.body.error.message).toBe("Only a failed case can be retried.");

    const app = testApp();
    const done = await openCase(app);
    await finishedCase(app, done.id);
    await request(app).post(`/api/cases/${done.id}/retry`).expect(409);
  });

  it("starts one run when asked twice at once", async () => {
    let runs = 0;
    const app = testApp({
      investigator: () => {
        runs += 1;
        return runs === 1 ? Promise.reject(new Error("Boom")) : new Promise(() => {});
      },
    });
    const { id } = await openCase(app);
    await finishedCase(app, id);

    const retry = () => request(app).post(`/api/cases/${id}/retry`);
    const statuses = (await Promise.all([retry(), retry()])).map((res) => res.status);

    expect(statuses.sort()).toEqual([200, 409]);
    expect(runs).toBe(2);
  });

  it("answers 404 for a case that doesn't exist", async () => {
    await request(testApp()).post(`/api/cases/${randomUUID()}/retry`).expect(404);
  });
});
