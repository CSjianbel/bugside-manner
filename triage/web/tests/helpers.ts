/** A fake triage server: stubs `fetch` and `EventSource`. All data is made up. */
import type { CaseView, Report } from "@triage/server/contracts";
import { act, waitFor } from "@testing-library/react";
import { vi } from "vitest";

export const CASE_ID = "7d1f6f0e-2b4a-4c3e-9a51-0c6f1c2d3e4f";
export const STARTED = "2026-12-23T09:30:00.000Z";

export function caseView(changes: Partial<CaseView> = {}): CaseView {
  return {
    id: CASE_ID,
    ticket: { message: "My task is gone.\nPlease help!" },
    status: "running",
    createdAt: STARTED,
    startedAt: STARTED,
    steps: [],
    ...changes,
  };
}

export const step = (text: string) => ({ at: STARTED, text });

export const report: Report = {
  summary: "Ada can't see a task she created.",
  severity: "medium",
  impact: "Ada can't open the task. Others with long lists have the same problem.",
  category: "code_bug",
  area: "Lists",
  cause: "The list stops at 50 tasks.",
  confidence: "confirmed",
  evidence: [
    {
      kind: "code",
      file: "src/list.ts",
      line: 12,
      finding: "Only 50 rows are read.",
      found: true,
    },
  ],
  ruledOut: [{ explanation: "The task was deleted", reason: "Its row is still there." }],
  nextSteps: ["Raise the limit", "Tell Ada the task is safe"],
  codeFix: { description: "Read every row.", snippet: "rows.slice(0, total)" },
  draftReply: "Hi Ada,\nyour task is safe. We don't know yet when the list will show it.",
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const apiError = (status: number, message: string) =>
  json(status, { error: { code: "TEST", message } });

export function networkFailure(): never {
  throw new TypeError("Failed to fetch");
}

type Handler = (body: unknown) => Response | Promise<Response>;

/** Routes by "METHOD /path". Change `routes` during a test to change the answers. */
export function fakeServer(routes: Record<string, Handler>) {
  const calls: { route: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const route = `${init.method ?? "GET"} ${new URL(String(input)).pathname}`;
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ route, body });
    const handler = routes[route];
    if (!handler) throw new Error(`Unexpected request: ${route}`);
    return handler(body);
  });

  const streams: FakeEventSource[] = [];
  class FakeEventSource extends EventTarget {
    static readonly CLOSED = 2;
    readyState = 1;
    constructor(readonly url: string) {
      super();
      streams.push(this);
    }
    close() {
      this.readyState = 2;
    }
  }
  vi.stubGlobal("EventSource", FakeEventSource);

  /** Waits for the page to open a stream, which can be just after it shows the case. */
  const emit = async (event: Event, readyState = 1) => {
    const stream = await waitFor(() => {
      const latest = streams.at(-1);
      if (!latest || latest.readyState === FakeEventSource.CLOSED)
        throw new Error("No open stream");
      return latest;
    });
    act(() => {
      stream.readyState = readyState;
      stream.dispatchEvent(event);
    });
  };
  return {
    calls,
    routes,
    streams,
    send: (view: CaseView) => emit(new MessageEvent("message", { data: JSON.stringify(view) })),
    /** The connection dropped; the browser is already trying again. */
    drop: () => emit(new Event("error"), 0),
    /** The server refused the stream, so the browser won't try again. */
    refuse: () => emit(new Event("error"), 2),
    reconnect: () => emit(new Event("open")),
  };
}
