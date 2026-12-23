import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { Ticket } from "../src/contracts.js";
import { finishedCase, gate, getCase, openCase, report, tempRunsDir, testApp } from "./helpers.js";

describe("opening a case", () => {
  it("starts a run and returns the case straight away", async () => {
    const app = testApp({ investigator: () => new Promise(() => {}) });

    const opened = await openCase(app, {
      message: "My task is gone",
      senderEmail: "ada@example.test",
    });

    expect(opened).toMatchObject({
      status: "running",
      ticket: { message: "My task is gone", senderEmail: "ada@example.test" },
      steps: [],
    });
    expect(await getCase(app, opened.id)).toEqual(opened);
  });

  it("gives the investigator the ticket and saves its steps and report", async () => {
    const seen: Ticket[] = [];
    const app = testApp({
      investigator: async (ticket, { step }) => {
        seen.push(ticket);
        await step("Read the message");
        await step("Looked for the task");
        return report;
      },
    });

    const { id } = await openCase(app, { message: "My task is gone" });
    const finished = await finishedCase(app, id);

    expect(seen).toEqual([{ message: "My task is gone" }]);
    expect(finished.status).toBe("done");
    expect(finished.steps.map((s) => s.text)).toEqual(["Read the message", "Looked for the task"]);
    expect(finished.report).toEqual(report);
    expect(finished.finishedAt! >= finished.startedAt).toBe(true);
  });

  it("shows the steps so far while the run is still going", async () => {
    const { open, opened } = gate();
    const reached = gate();
    const app = testApp({
      investigator: async (_ticket, { step }) => {
        await step("Read the message");
        reached.open();
        await opened;
        return report;
      },
    });

    const { id } = await openCase(app);
    await reached.opened;

    const view = await getCase(app, id);
    expect(view.status).toBe("running");
    expect(view.steps.map((s) => s.text)).toEqual(["Read the message"]);
    open();
    expect((await finishedCase(app, id)).status).toBe("done");
  });

  it("still has the case after the server restarts", async () => {
    const runsDir = tempRunsDir();
    const app = testApp({ runsDir });
    const { id } = await openCase(app);
    const finished = await finishedCase(app, id);

    expect(await getCase(testApp({ runsDir }), id)).toEqual(finished);
  });

  it.each([randomUUID(), "nope", "..%2F..%2Fpackage.json"])(
    "answers 404 for a case that doesn't exist (%s)",
    async (id) => {
      const res = await request(testApp()).get(`/api/cases/${id}`).expect(404);
      expect(res.body.error.message).toBe("There is no case with this ID.");
    },
  );
});
