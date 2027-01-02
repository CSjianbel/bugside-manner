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
import { CaseView, type Findings, type Report } from "../src/contracts.js";
import type { Investigator } from "../src/cases/investigator.js";
import { openSourceFiles } from "../src/target/source-files.js";

export const WEB_ORIGIN = "http://localhost:3500";

/** What a scripted investigator hands in. `testApp`'s app has the line it cites. */
export const findings: Findings = {
  summary: "Ada can't see a task she created.",
  severity: "medium",
  impact: "Ada can't open the task. Anyone with more than 50 tasks has the same problem.",
  category: "code_bug",
  cause: "The list stops at 50 tasks.",
  confidence: "confirmed",
  evidence: [{ kind: "code", file: "src/list.ts", line: 12, finding: "Only 50 rows are read." }],
  ruledOut: [{ explanation: "The task was deleted", reason: "Its row is still there." }],
  nextSteps: ["Raise the limit"],
  codeFix: { description: "Read every row.", snippet: "rows.slice(0, total)" },
  draftReply: "Hi Ada, your task is safe. We are looking into why the list leaves it out.",
};

/** The same, once the server has checked it. */
export const report: Report = {
  ...findings,
  evidence: [
    {
      kind: "code",
      file: "src/list.ts",
      line: 12,
      finding: "Only 50 rows are read.",
      found: true,
    },
  ],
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
  return findings;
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

type TestAppOptions = {
  investigator?: Investigator;
  runsDir?: string;
  /** The app's source. By default one file, with the line that `findings` cites. */
  source?: Record<string, string>;
  areas?: string[];
};

export function testApp(options: TestAppOptions = {}) {
  const sourceDir = tempDir();
  writeFiles(sourceDir, options.source ?? { "src/list.ts": "// a line\n".repeat(12) });
  const source = openSourceFiles(sourceDir);
  return createApp({
    log: pino({ level: "silent" }),
    target: {
      files: {
        list: async () => (await source).list(),
        readText: async (file) => (await source).readText(file),
      },
      areas: options.areas ?? [],
    },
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
