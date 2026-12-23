import { randomUUID } from "node:crypto";
import { describe, expect, it, onTestFinished } from "vitest";
import { CaseView } from "../src/contracts.js";
import {
  finishedCase,
  gate,
  listen,
  openCase,
  report,
  tempRunsDir,
  testApp,
  WEB_ORIGIN,
} from "./helpers.js";

type App = ReturnType<typeof testApp>;

/** Follows a case the way the page does. `next()` is undefined once the stream ends. */
async function follow(app: App, id: string) {
  const abort = new AbortController();
  onTestFinished(() => abort.abort());
  const res = await fetch(`${await listen(app)}/api/cases/${id}/events`, {
    headers: { origin: WEB_ORIGIN },
    signal: abort.signal,
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  return {
    stop: () => abort.abort(),
    async next(): Promise<CaseView | undefined> {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await reader.read();
        if (done) return undefined;
        buffer += value;
      }
      const end = buffer.indexOf("\n\n");
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      return CaseView.parse(JSON.parse(event.replace(/^data: /, "")));
    },
  };
}

/** An investigator that takes one step each time the test says so, then reports. */
function steppedApp(steps: string[]) {
  const gates = [...steps, "report"].map(gate);
  const app = testApp({
    investigator: async (_ticket, { step }) => {
      for (const [i, text] of steps.entries()) {
        await gates[i]!.opened;
        await step(text);
      }
      await gates[steps.length]!.opened;
      return report;
    },
  });
  return { app, advance: (i: number) => gates[i]!.open() };
}

const texts = (view: CaseView | undefined) => view?.steps.map((s) => s.text);

describe("following a case", () => {
  it("sends the case, then each change as it happens, then ends", async () => {
    const { app, advance } = steppedApp(["Read the message", "Looked for the\ntask"]);
    const { id } = await openCase(app);
    const page = await follow(app, id);

    expect(await page.next()).toMatchObject({ status: "running", steps: [] });
    advance(0);
    expect(texts(await page.next())).toEqual(["Read the message"]);
    advance(1);
    expect(texts(await page.next())).toEqual(["Read the message", "Looked for the\ntask"]);
    advance(2);
    expect(await page.next()).toMatchObject({ status: "done", report });
    expect(await page.next()).toBeUndefined();
  });

  it("catches up a page that joins late or was refreshed", async () => {
    const { app, advance } = steppedApp(["Read the message", "Looked for the task"]);
    const { id } = await openCase(app);
    const first = await follow(app, id);
    await first.next();
    advance(0);
    await first.next();
    first.stop();

    const second = await follow(app, id);

    expect(texts(await second.next())).toEqual(["Read the message"]);
    advance(1);
    expect(texts(await second.next())).toEqual(["Read the message", "Looked for the task"]);
  });

  it("sends a finished case once and ends", async () => {
    const app = testApp();
    const { id } = await openCase(app);
    const finished = await finishedCase(app, id);

    const page = await follow(app, id);

    expect(await page.next()).toEqual(finished);
    expect(await page.next()).toBeUndefined();
  });

  it("tells a page that reconnects after a restart that the run stopped", async () => {
    const runsDir = tempRunsDir();
    const stuck = testApp({ runsDir, investigator: () => new Promise(() => {}) });
    const { id } = await openCase(stuck);

    const page = await follow(testApp({ runsDir }), id);

    expect((await page.next())?.status).toBe("failed");
    expect(await page.next()).toBeUndefined();
  });

  it("answers 404 for a case that doesn't exist", async () => {
    const res = await fetch(`${await listen(testApp())}/api/cases/${randomUUID()}/events`);
    expect(res.status).toBe(404);
  });
});
