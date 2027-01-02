import type { CaseView, Source } from "@triage/server/contracts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CasePage } from "@/components/case-page";
import { CASE_ID, caseView, fakeServer, json, report, STARTED, step } from "./helpers";

const LOAD = `GET /api/cases/${CASE_ID}`;

/** A step taken `seconds` into the run. */
const at = (seconds: number, source: Source, text: string) => ({
  at: new Date(Date.parse(STARTED) + seconds * 1000).toISOString(),
  source,
  text,
});

const STEPS = [
  at(2, "code", "Read list.ts"),
  at(20, "database", "Looked up the task"),
  at(40, "code", "Read routes.ts"),
  at(58, "case", "Wrote the report"),
];
const finished: Partial<CaseView> = {
  status: "done",
  finishedAt: "2026-12-23T09:31:00.000Z",
  steps: STEPS,
  report,
};

async function open(changes: Partial<CaseView>) {
  const server = fakeServer({ [LOAD]: () => json(200, caseView(changes)) });
  render(<CasePage id={CASE_ID} />);
  await screen.findByRole("status");
  return server;
}

const trace = () => screen.getByRole("figure", { name: "Trace" });
/** The marks are for pointing at; their text is in the list of steps. */
const marks = () => within(trace()).queryAllByTestId("mark");
const item = (text: string) => screen.getByText(text, { selector: "li *" }).closest("li")!;

afterEach(() => vi.useRealTimers());

describe("the trace", () => {
  it("shows where the agent looked, and what it never checked", async () => {
    await open(finished);

    for (const lane of [
      "Case: 1 step",
      "Code: 2 steps",
      "Database: 1 step",
      "Logs: 0 steps",
      "Health: 0 steps",
    ]) {
      expect(trace()).toHaveTextContent(lane);
    }
    expect(marks()).toHaveLength(4);
  });

  it("places each step by its time in the run", async () => {
    await open(finished);

    const left = marks().map((mark) => Math.round(parseFloat(mark.style.left)));
    expect(left).toEqual([3, 33, 67, 97]);
  });

  it("grows as steps arrive", async () => {
    const server = await open({ steps: [] });
    expect(marks()).toHaveLength(0);

    await server.send(caseView({ steps: STEPS.slice(0, 1) }));
    expect(marks()).toHaveLength(1);
    await server.send(caseView({ steps: STEPS.slice(0, 2) }));
    expect(marks()).toHaveLength(2);
    expect(trace()).toHaveTextContent("Database: 1 step");
  });

  it("joins steps in one place that are too close to tell apart", async () => {
    await open({
      ...finished,
      steps: [
        at(10, "code", "Read a.ts"),
        at(10.2, "code", "Read b.ts"),
        at(10.4, "code", "Read c.ts"),
        at(10.5, "logs", "Searched the logs"),
      ],
    });

    expect(marks()).toHaveLength(2);
    await userEvent.setup().hover(marks()[0]!);
    expect(trace()).toHaveTextContent("3 steps, 10 s to 10 s");
    for (const text of ["Read a.ts", "Read b.ts", "Read c.ts"]) {
      expect(item(text)).toHaveAttribute("data-hot");
    }
    expect(item("Searched the logs")).not.toHaveAttribute("data-hot");
  });

  it("highlights the step in the list when its mark is pointed at, and says what it is", async () => {
    await open(finished);
    const user = userEvent.setup();

    await user.hover(marks()[1]!);
    expect(item("Looked up the task")).toHaveAttribute("data-hot");
    expect(item("Read list.ts")).not.toHaveAttribute("data-hot");
    expect(trace()).toHaveTextContent("20 s Looked up the task");

    await user.unhover(marks()[1]!);
    expect(item("Looked up the task")).not.toHaveAttribute("data-hot");
    expect(trace()).not.toHaveTextContent("Looked up the task");
  });

  it("highlights the mark when its step is pointed at in the list", async () => {
    await open(finished);
    const user = userEvent.setup();

    await user.hover(item("Read routes.ts"));
    expect(marks().map((mark) => mark.hasAttribute("data-hot"))).toEqual([
      false,
      false,
      true,
      false,
    ]);

    await user.unhover(item("Read routes.ts"));
    expect(marks().some((mark) => mark.hasAttribute("data-hot"))).toBe(false);
  });

  it("drops the highlight when the run ends under the pointer", async () => {
    const server = await open({ steps: STEPS });
    await userEvent.setup().hover(item("Read routes.ts"));
    expect(marks()[2]).toHaveAttribute("data-hot");

    await server.send(caseView(finished));

    expect(marks().some((mark) => mark.hasAttribute("data-hot"))).toBe(false);
  });

  it("drops the highlight when a retry clears the steps under the pointer", async () => {
    const server = await open({ status: "failed", error: "Overloaded.", steps: STEPS });
    server.routes[`POST /api/cases/${CASE_ID}/retry`] = () => json(200, caseView());
    const user = userEvent.setup();
    await user.hover(marks()[0]!);

    screen.getByRole("button", { name: "Retry" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(marks()).toHaveLength(0));
    await server.send(caseView({ steps: STEPS.slice(0, 1) }));

    expect(marks()[0]).not.toHaveAttribute("data-hot");
    expect(trace()).not.toHaveTextContent("Read list.ts");
  });

  it("names the place beside each step", async () => {
    await open(finished);

    expect(item("Looked up the task")).toHaveTextContent("Looked up the task Database 20 s");
  });

  it("is left out of a case saved before steps had a source", async () => {
    await open({ ...finished, steps: [...STEPS, step("Read the message")] });

    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.getByText("Read the message")).toBeInTheDocument();
  });
});

describe("the facts", () => {
  const fact = (name: string) => screen.queryByText(name, { selector: "dt" })?.nextSibling;

  it("show when the run started, how many steps it took and what it cost", async () => {
    await open({
      ...finished,
      startedAt: new Date(2026, 11, 23, 9, 30).toISOString(),
      usage: { costUsd: 0.4183, turns: 9, inputTokens: 1, outputTokens: 1 },
    });

    expect(fact("Started")).toHaveTextContent("23 Dec, 09:30");
    expect(fact("Steps")).toHaveTextContent("4");
    expect(fact("Estimated cost")).toHaveTextContent("$0.42");
  });

  it("don't round a small cost down to nothing", async () => {
    const usage = { costUsd: 0.002, turns: 1, inputTokens: 1, outputTokens: 1 };
    await open({ ...finished, usage });

    expect(fact("Estimated cost")).toHaveTextContent("under $0.01");
  });

  it("leave the cost out while it isn't known", async () => {
    await open({ steps: STEPS.slice(0, 2) });

    expect(fact("Steps")).toHaveTextContent("2");
    expect(fact("Estimated cost")).toBeUndefined();
  });
});

describe("the clock", () => {
  it("stops while the connection is down, because the run can't be seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const startedAt = new Date(Date.now() - 65_000).toISOString();
    const server = await open({ startedAt });
    expect(screen.getByText("1 min 5 s")).toBeInTheDocument();

    await server.drop();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.getByText(/^1 min [56] s$/)).toBeInTheDocument();

    await server.reconnect();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(screen.getByText(/^1 min 1[5-9] s$/)).toBeInTheDocument();
  });
});
