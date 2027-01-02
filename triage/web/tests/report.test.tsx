import type { Report } from "@triage/server/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CasePage } from "@/components/case-page";
import { CASE_ID, caseView, fakeServer, json, report } from "./helpers";

/** Opens a finished case with this report. */
async function open(shown: Report) {
  fakeServer({
    [`GET /api/cases/${CASE_ID}`]: () => json(200, caseView({ status: "done", report: shown })),
  });
  render(<CasePage id={CASE_ID} />);
  await screen.findByText(shown.summary);
  return userEvent.setup();
}

/** The facts above the trace, by name. */
const facts = () =>
  Object.fromEntries(
    screen
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling!.textContent]),
  );

describe("the facts of a report", () => {
  it("name the category, area, confidence and severity in plain words", async () => {
    await open(report);

    expect(facts()).toMatchObject({
      Category: "Bug in the code",
      Area: "Lists",
      Confidence: "Confirmed",
      Severity: "Medium",
    });
  });

  it("leave out the area when the app lists none", async () => {
    await open({ ...report, area: undefined });

    expect(facts()).not.toHaveProperty("Area");
  });

  it("say what an older report didn't record", async () => {
    const { summary, cause, nextSteps } = report;
    await open({
      summary,
      cause,
      nextSteps,
      evidence: [{ kind: "code", file: "src/list.ts", line: 12, finding: "Only 50." }],
    });

    expect(facts()).toMatchObject({ Category: "Not recorded", Confidence: "Not recorded" });
    expect(screen.queryByText("Draft reply")).not.toBeInTheDocument();
    expect(screen.queryByText("Ruled out")).not.toBeInTheDocument();
    // It was never checked, so it is neither found nor missing.
    expect(screen.queryByText(/line exists|no such line/i)).not.toBeInTheDocument();
  });
});

describe("the parts of a report", () => {
  it("shows the next steps and cause straight away, and the rest when it is opened", async () => {
    const user = await open(report);
    expect(screen.getByText("Raise the limit")).toBeVisible();
    expect(screen.getByText(report.cause)).toBeVisible();

    for (const [title, text] of [
      ["Evidence", "Only 50 rows are read."],
      ["Ruled out", "Its row is still there."],
      ["Suggested code change", "rows.slice(0, total)"],
      ["Draft reply", /your task is safe/],
    ] as const) {
      expect(screen.getByText(text)).not.toBeVisible();
      await user.click(screen.getByRole("heading", { name: title }));
      expect(screen.getByText(text)).toBeVisible();
    }
  });

  it("marks evidence the server couldn't find, also before it is opened", async () => {
    const user = await open({
      ...report,
      evidence: [
        { kind: "code", file: "src/list.ts", line: 99, finding: "It stops here.", found: false },
        { kind: "request", requestId: "req-1", finding: "It failed.", found: false },
        { kind: "query", sql: "SELECT 1", finding: "The row is there.", found: true },
      ],
    });
    expect(screen.getByText("2 of 3 not found")).toBeVisible();

    await user.click(screen.getByRole("heading", { name: "Evidence" }));

    const items = within(screen.getByRole("list", { name: "Evidence" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("There is no such line");
    expect(items[1]).toHaveTextContent("Never seen in this run");
    expect(items[2]).toHaveTextContent("Ran in this run");
  });

  it("says why a report isn't confirmed when the agent said it was", async () => {
    const user = await open({ ...report, confidence: "likely", confidenceLowered: true });

    expect(facts()).toMatchObject({ Confidence: "Likely" });
    expect(screen.getByText(/cites no evidence that could be found/)).toBeVisible();
    // The reply was written before the server lowered it, so it may promise too much.
    await user.click(screen.getByRole("heading", { name: "Draft reply" }));
    expect(screen.getByText(/Tone it down/)).toBeVisible();
  });
});

it("copies the draft reply as it is, and says so", async () => {
  const user = await open(report);
  await user.click(screen.getByRole("heading", { name: "Draft reply" }));

  await user.click(screen.getByRole("button", { name: "Copy reply" }));

  expect(await navigator.clipboard.readText()).toBe(report.draftReply);
  expect(screen.getByText("Copied")).toBeInTheDocument();
});
