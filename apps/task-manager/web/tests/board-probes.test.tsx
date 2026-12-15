/**
 * Back button, hostile `?task=` values, rapid status changes and long titles.
 * All data is made up.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, deferred, json } from "./helpers/api";
import {
  boardGateway,
  brief,
  CREATE,
  GET,
  loaded,
  opener,
  PATCH,
  patched,
  renderBoard,
  says,
  serverError,
  task,
  titleIn,
} from "./helpers/board";
import { taskParam, visit } from "./helpers/board-navigation";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const dialog = () => screen.getByRole("dialog");
const field = (label: string) => within(dialog()).getByLabelText(label);
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 40)));
const back = () => act(async () => window.history.back());

async function open() {
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(brief.title));
  return user;
}

const sent = (api: ReturnType<typeof boardGateway>) =>
  api.callsTo(PATCH(brief)).map((call) => call.body);

describe("browser Back with pending edits", () => {
  it("saves the edit once, with only that field", async () => {
    const api = boardGateway();
    const user = await open();
    await user.type(field("Title"), " v2");
    await back();
    await gone();
    await settle();
    expect(sent(api)).toEqual([{ title: `${brief.title} v2` }]);
  });

  it("reports a failure and keeps the text for next time", async () => {
    boardGateway(undefined, { [PATCH(brief)]: serverError });
    const user = await open();
    await user.type(field("Description"), " More.");
    await back();
    await gone();
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't save the description/i);
    await user.click(opener(brief.title));
    expect(field("Description")).toHaveValue("Two pages at most. More.");
  });

  it("can still close after Back then reopening", async () => {
    boardGateway();
    const user = await open();
    await back();
    await gone();
    await user.click(opener(brief.title));
    await user.keyboard("{Escape}");
    await gone();
    expect(taskParam()).toBeNull();
    expect(window.location.pathname).toBe(`/teams/${TEAM_ID}`);
  });
});

describe("save that fails after the task was reopened", () => {
  it("does not silently drop the typed text from the open sheet", async () => {
    const gate = deferred();
    boardGateway(undefined, { [PATCH(brief)]: () => gate.promise });
    const user = await open();
    await user.type(field("Description"), " More.");
    await user.keyboard("{Escape}");
    await gone();
    await user.click(opener(brief.title));
    await act(async () => gate.resolve(serverError()));
    await settle();
    const inSheet =
      (field("Description") as HTMLTextAreaElement).value.includes("More.") ||
      within(dialog()).queryByRole("alert") !== null;
    expect(inSheet).toBe(true);
  });
});

describe("hostile ?task= values", () => {
  it.each(["..", ".", "../me", "a/b?c=1", '"]<x>'])("%s says not found, no PATCH", async (id) => {
    const api = boardGateway();
    api.routes[`GET /api/tasks/${encodeURIComponent(id)}`] = () =>
      apiError(400, "VALIDATION_FAILED", "Invalid id");
    api.routes["GET /api/"] = () => apiError(404, "NOT_FOUND", "Not found");
    api.routes["GET /api/tasks/"] = () => apiError(400, "VALIDATION_FAILED", "teamId");
    visit(`/teams/${TEAM_ID}?task=${encodeURIComponent(id)}`);
    renderBoard();
    await waitFor(() => expect(says(document.body, /task not found/i)).toBe(true));
    expect(api.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("never shows another team's task", async () => {
    const other = task(8, "Secret elsewhere", { teamId: "b0000000-0000-4000-8000-000000000001" });
    boardGateway(undefined, { [GET(other)]: () => json(200, other) });
    visit(`/teams/${TEAM_ID}?task=${other.id}`);
    renderBoard();
    await waitFor(() => expect(says(document.body, /task not found/i)).toBe(true));
    expect(says(document.body, /Secret elsewhere/)).toBe(false);
  });
});

describe("rapid status changes", () => {
  it.each([
    ["middle", [true, false, true], "TODO", "todo"],
    ["last", [true, true, false], "DONE", "done"],
    ["first two", [false, false, true], "TODO", "todo"],
    ["all", [false, false, false], "TODO", "todo"],
  ] as const)("settles right when the %s fails", async (_n, results, value, col) => {
    const api = boardGateway();
    const gates = results.map(() => deferred());
    let n = 0;
    api.routes[PATCH(brief)] = () => gates[n++]!.promise;
    const user = await open();
    for (const s of ["IN_PROGRESS", "DONE", "TODO"]) await user.selectOptions(field("Status"), s);
    for (let i = 0; i < 3; i++) {
      await waitFor(() => expect(sent(api)).toHaveLength(i + 1));
      const response = results[i]
        ? json(200, patched(brief, api.callsTo(PATCH(brief))[i]!))
        : serverError();
      await act(async () => gates[i]!.resolve(response));
    }
    await settle();
    expect(sent(api)).toEqual([{ status: "IN_PROGRESS" }, { status: "DONE" }, { status: "TODO" }]);
    expect(field("Status")).toHaveValue(value);
    expect(titleIn(col, brief.title)).toBeInTheDocument();
    expect(screen.queryByRole("alert") !== null).toBe(!results[2]);
  });
});

describe("long titles", () => {
  it.each([201, 5000])("says why a %i-character new task is refused", async (length) => {
    const api = boardGateway();
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("New task"));
    await user.paste("x".repeat(length));
    await user.keyboard("{Enter}");
    expect(await screen.findByText(/200 characters or fewer/i)).toBeInTheDocument();
    expect(screen.getByLabelText("New task")).toHaveValue("x".repeat(length));
    expect(api.callsTo(CREATE)).toHaveLength(0);
  });

  it("accepts exactly 200 characters with spaces around", async () => {
    const made = task(9, "y".repeat(200));
    const api = boardGateway(undefined, { [CREATE]: () => json(201, made) });
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("New task"));
    await user.paste(`  ${"y".repeat(200)}  `);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(api.callsTo(CREATE)).toHaveLength(1));
    expect(api.callsTo(CREATE)[0]!.body).toEqual({ teamId: TEAM_ID, title: made.title });
  });
});
