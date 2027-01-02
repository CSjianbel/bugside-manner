import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pino } from "pino";
import request from "supertest";
import { onTestFinished } from "vitest";
import { createApp } from "../src/app.js";
import { CaseView, type Report } from "../src/contracts.js";
import type { Investigator } from "../src/investigator.js";

export const WEB_ORIGIN = "http://localhost:3500";

export const report: Report = {
  summary: "Ada can't see a task she created.",
  cause: "The list stops at 50 tasks.",
  evidence: [{ file: "src/list.ts", line: 12, finding: "Only 50 rows are read." }],
  nextSteps: ["Raise the limit"],
};

/** Where the made-up apps' log lines keep what is searched for. */
export const LOG_FIELDS = {
  time: "time",
  level: "level",
  service: "service",
  requestId: "requestId",
  user: "userId",
  path: "path",
  status: "status",
};

/** An investigator that records one step and reports. */
export const quickInvestigator: Investigator = async (_ticket, { step }) => {
  await step("Read the message", "case");
  return report;
};

/** An empty folder, removed when the test ends. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "triage-test-"));
  // Retries, because a case the test left running may still be saving into it.
  onTestFinished(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

export const tempRunsDir = tempDir;

/** Writes files, by their path from `dir`, and the folders they need. */
export function writeFiles(dir: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

export function testApp(options: { investigator?: Investigator; runsDir?: string } = {}) {
  return createApp({
    log: pino({ level: "silent" }),
    investigator: options.investigator ?? quickInvestigator,
    runsDir: options.runsDir ?? tempRunsDir(),
    webOrigins: [WEB_ORIGIN],
  });
}

export type App = ReturnType<typeof testApp>;

export async function openCase(app: App, body: object = { message: "My task is gone" }) {
  const res = await request(app).post("/api/cases").send(body).expect(201);
  return CaseView.parse(res.body);
}

export async function getCase(app: App, id: string) {
  const res = await request(app).get(`/api/cases/${id}`).expect(200);
  return CaseView.parse(res.body);
}

/** Polls until the case stops running. */
export async function finishedCase(app: App, id: string): Promise<CaseView> {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    const view = await getCase(app, id);
    if (view.status !== "running") return view;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("The case never finished");
}

/** Lets a test decide when the investigator moves on. */
export function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

/** Listens on a real port, for tests that need a streaming response. */
export async function listen(app: App): Promise<string> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
