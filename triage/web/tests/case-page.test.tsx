import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CasePage } from "@/components/case-page";
import {
  apiError,
  CASE_ID,
  caseView,
  fakeServer,
  json,
  networkFailure,
  report,
  step,
} from "./helpers";

const LOAD = `GET /api/cases/${CASE_ID}`;
const RETRY = `POST /api/cases/${CASE_ID}/retry`;

/** Each step's text, without the time beside it. */
const steps = () =>
  within(screen.getByRole("list", { name: "Steps" }))
    .queryAllByRole("listitem")
    .map((item) => item.textContent.replace(/ \d+ s$/, ""));
const status = () => screen.getByRole("status");

function open(routes: Parameters<typeof fakeServer>[0]) {
  const server = fakeServer(routes);
  render(<CasePage id={CASE_ID} />);
  return server;
}

describe("watching a case", () => {
  it("shows the client's message, then steps as they happen, then the report", async () => {
    const server = open({
      [LOAD]: () =>
        json(200, caseView({ ticket: { message: "It's gone", senderEmail: "ada@example.test" } })),
    });
    expect(await screen.findByText("It's gone")).toBeInTheDocument();
    expect(screen.getByText("ada@example.test")).toBeInTheDocument();
    expect(status()).toHaveTextContent("Investigating");

    await server.send(caseView({ steps: [step("Read the message")] }));
    expect(steps()).toEqual(["Read the message"]);
    await server.send(caseView({ steps: [step("Read the message"), step("Looked for the task")] }));
    expect(steps()).toEqual(["Read the message", "Looked for the task"]);
    expect(screen.queryByRole("heading", { name: "Report" })).not.toBeInTheDocument();

    await server.send(
      caseView({
        status: "done",
        finishedAt: "2026-12-23T09:31:05.000Z",
        steps: [step("Read the message")],
        report,
      }),
    );
    expect(status()).toHaveTextContent("Report ready");
    expect(status()).toHaveTextContent("1 min 5 s");
    expect(screen.getByRole("heading", { name: "Report" })).toBeInTheDocument();
    expect(screen.getByText(report.summary)).toBeInTheDocument();
    expect(screen.getByText(report.cause)).toBeInTheDocument();
    expect(screen.getByText("src/list.ts:12")).toBeInTheDocument();
    expect(screen.getByText("Only 50 rows are read.")).toBeInTheDocument();
    expect(screen.getByText("Tell Ada the task is safe")).toBeInTheDocument();
    expect(server.streams[0]!.readyState).toBe(2);
  });

  it("picks up where it was after a refresh, and doesn't follow a finished case", async () => {
    const server = open({
      [LOAD]: () =>
        json(200, caseView({ status: "done", steps: [step("Read the message")], report })),
    });

    expect(await screen.findByText(report.summary)).toBeInTheDocument();
    expect(steps()).toEqual(["Read the message"]);
    expect(server.streams).toHaveLength(0);
  });

  it("copies where the evidence is, and says so", async () => {
    open({ [LOAD]: () => json(200, caseView({ status: "done", report })) });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Copy src/list.ts:12" }));

    expect(await navigator.clipboard.readText()).toBe("src/list.ts:12");
    expect(screen.getByText("Copied")).toBeInTheDocument();
  });

  it("says when the connection drops, and stops saying it once it is back", async () => {
    const server = open({ [LOAD]: () => json(200, caseView()) });
    await screen.findByRole("status");

    await server.drop();
    expect(status()).toHaveTextContent("Connection lost. Reconnecting");

    await server.reconnect();
    expect(status()).toHaveTextContent("Investigating");
  });

  it("stops waiting when live updates are refused, and can pick them up again", async () => {
    const server = open({ [LOAD]: () => json(200, caseView()) });
    await screen.findByRole("status");

    await server.refuse();
    expect(screen.getByRole("alert")).toHaveTextContent("Live updates stopped");

    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Investigating");
    await server.send(caseView({ steps: [step("Read the message")] }));
    expect(steps()).toEqual(["Read the message"]);
  });

  it("keeps the case on screen when live updates are refused", async () => {
    const server = open({
      [LOAD]: () => json(200, caseView({ steps: [step("Read the message")] })),
    });
    await screen.findByRole("status");

    await server.refuse();

    expect(screen.getByText(/My task is gone/)).toBeInTheDocument();
    expect(steps()).toEqual(["Read the message"]);
    expect(status()).toHaveTextContent("Connection lost");
    expect(status()).not.toHaveTextContent("Investigating");
  });

  it("shows how far into the run each step came", async () => {
    open({
      [LOAD]: () =>
        json(
          200,
          caseView({
            steps: [
              { at: "2026-12-23T09:30:04.000Z", text: "Read the message" },
              { at: "2026-12-23T09:31:10.000Z", text: "Looked for the task" },
            ],
          }),
        ),
    });

    const [first, second] = await screen.findAllByRole("listitem");
    expect(first).toHaveTextContent("Read the message 4 s");
    expect(second).toHaveTextContent("Looked for the task 1 min 10 s");
  });

  it("counts the time while a case runs", async () => {
    const started = new Date(Date.now() - 65_000).toISOString();
    open({ [LOAD]: () => json(200, caseView({ startedAt: started })) });

    expect(await screen.findByText("1 min 5 s")).toBeInTheDocument();
    expect(await screen.findByText("1 min 6 s", {}, { timeout: 2500 })).toBeInTheDocument();
    // Announcing every second would drown out the steps.
    expect(status()).not.toHaveTextContent("min");
  });

  it("offers a way to start a new case", async () => {
    open({ [LOAD]: () => json(200, caseView()) });

    expect(await screen.findByRole("link", { name: "New case" })).toHaveAttribute("href", "/");
  });

  it("shows markup in a message as text", async () => {
    const message = "<img src=x onerror=alert(1)> **help**";
    open({ [LOAD]: () => json(200, caseView({ ticket: { message } })) });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("a failed run", () => {
  const failed = caseView({
    status: "failed",
    error: "The model is overloaded.",
    steps: [step("Read the message")],
  });

  it("shows what went wrong and retries on the same page", async () => {
    const server = open({ [LOAD]: () => json(200, failed), [RETRY]: () => json(200, caseView()) });
    const user = userEvent.setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("The model is overloaded.");
    expect(steps()).toEqual(["Read the message"]);

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(status()).toHaveTextContent("Investigating"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await server.send(caseView({ status: "done", steps: [step("Second try")], report }));
    expect(steps()).toEqual(["Second try"]);
    expect(screen.getByText(report.summary)).toBeInTheDocument();
  });

  it("catches up when the case was already retried in another tab", async () => {
    const server = open({
      [LOAD]: () => json(200, failed),
      [RETRY]: () => apiError(409, "Only a failed case can be retried."),
    });
    const retry = await screen.findByRole("button", { name: "Retry" });
    server.routes[LOAD] = () => json(200, caseView({ status: "done", report }));

    await userEvent.setup().click(retry);

    expect(await screen.findByText(report.summary)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the retry can't start, and can be tried again", async () => {
    const server = open({ [LOAD]: () => json(200, failed), [RETRY]: networkFailure });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("The triage server isn't answering"),
    );
    server.routes[RETRY] = () => json(200, caseView());
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(status()).toHaveTextContent("Investigating"));
  });
});

describe("a case that can't be shown", () => {
  it("says when there is no such case", async () => {
    open({ [LOAD]: () => apiError(404, "There is no case with this ID.") });

    expect(await screen.findByRole("alert")).toHaveTextContent("There is no case with this ID.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers another try when the server can't be reached", async () => {
    const server = open({ [LOAD]: networkFailure });
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't answering");

    server.routes[LOAD] = () => json(200, caseView());
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Investigating");
  });
});
