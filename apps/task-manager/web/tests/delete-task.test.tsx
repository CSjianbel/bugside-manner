/**
 * Deleting a task from its sheet, through `TeamBoard({ teamId })` with a stubbed
 * API. "Delete task" asks first; the request goes out only on the second press.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, deferred, networkFailure, noContent } from "./helpers/api";
import {
  boardGateway,
  brief,
  GET,
  loaded,
  opener,
  PATCH,
  renderBoard,
  says,
  serverError,
  statusTrigger,
  titleIn,
  venue,
} from "./helpers/board";
import { taskParam, visit } from "./helpers/board-navigation";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const DELETE = `DELETE /api/tasks/${brief.id}`;
const notFound = () => apiError(404, "NOT_FOUND", "Not found");

const dialog = () => screen.getByRole("dialog");
const button = (name: RegExp) => within(dialog()).getByRole("button", { name });
const question = () => within(dialog()).queryByRole("group", { name: /delete this task\?/i });
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

async function open() {
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(brief.title));
  await screen.findByRole("dialog");
  return user;
}

/** Opens the sheet and gets as far as the question. */
async function ask() {
  const user = await open();
  await user.click(button(/^delete task$/i));
  await waitFor(() => expect(question()).toBeInTheDocument());
  return user;
}

const confirm = () => button(/^delete for everyone$/i);

describe("deleting a task", () => {
  it("asks first, then deletes it, closes the sheet and takes it off the board", async () => {
    const api = boardGateway(undefined, { [DELETE]: noContent });
    const user = await ask();
    expect(api.callsTo(DELETE)).toHaveLength(0);
    expect(question()).toHaveTextContent(/everyone in the team/i);

    await user.click(confirm());

    await gone();
    expect(taskParam()).toBeNull();
    expect(titleIn("todo", brief.title)).not.toBeInTheDocument();
    expect(titleIn("doing", venue.title)).toBeInTheDocument();
    expect(api.callsTo(DELETE)).toHaveLength(1);
    expect(screen.getByText(`Deleted ${brief.title}`)).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("board-title")).toHaveFocus());
  });

  it.each(["Escape", "the keep button"])("changes nothing when declined with %s", async (how) => {
    const api = boardGateway(undefined, { [DELETE]: noContent });
    const user = await ask();
    expect(button(/^keep it$/i)).toHaveFocus();

    if (how === "Escape") await user.keyboard("{Escape}");
    else await user.click(button(/^keep it$/i));

    expect(question()).not.toBeInTheDocument();
    expect(dialog()).toBeInTheDocument();
    expect(button(/^delete task$/i)).toHaveFocus();
    expect(api.callsTo(DELETE)).toHaveLength(0);
  });

  it("never calls the task missing while its own sheet closes", async () => {
    boardGateway(undefined, { [DELETE]: noContent });
    const user = await ask();
    let flashed = false;
    const watcher = new MutationObserver(() => {
      flashed ||= screen.queryByText("Task not found") !== null;
    });
    watcher.observe(document.body, { childList: true, subtree: true });

    await user.click(confirm());
    await gone();

    watcher.disconnect();
    expect(flashed).toBe(false);
  });

  it("still shows how it went when the sheet is closed and opened again", async () => {
    const gate = deferred();
    boardGateway(undefined, { [DELETE]: () => gate.promise });
    const user = await ask();
    await user.click(confirm());
    await user.keyboard("{Escape}");
    await gone();
    await user.click(opener(brief.title));
    expect(confirm()).toHaveAttribute("aria-disabled", "true");

    gate.resolve(serverError());

    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(/couldn't delete/i);
    await user.click(button(/^keep it$/i));
    expect(button(/^delete task$/i)).toHaveFocus();
    expect(within(dialog()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps Tab inside the sheet while the request is on its way", async () => {
    const gate = deferred();
    boardGateway(undefined, { [DELETE]: () => gate.promise });
    const user = await ask();
    await user.click(confirm());

    await user.tab();
    expect(button(/^close$/i)).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm()).toHaveFocus();

    gate.resolve(noContent());
    await gone();
  });

  it("moves focus to the board if the sheet was closed before it went through", async () => {
    const gate = deferred();
    boardGateway(undefined, { [DELETE]: () => gate.promise });
    const user = await ask();
    await user.click(confirm());
    await user.keyboard("{Escape}");
    await gone();
    await waitFor(() => expect(opener(brief.title)).toHaveFocus());

    gate.resolve(noContent());

    await waitFor(() => expect(titleIn("todo", brief.title)).not.toBeInTheDocument());
    expect(document.getElementById("board-title")).toHaveFocus();
  });

  it("sends one request however often it is pressed", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [DELETE]: () => gate.promise });
    const user = await ask();

    await user.click(confirm());
    await user.click(confirm());
    expect(api.callsTo(DELETE)).toHaveLength(1);
    expect(titleIn("todo", brief.title)).toBeInTheDocument();

    gate.resolve(noContent());
    await gone();
  });
});

describe("when deleting fails", () => {
  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("says so after %s, keeps the task, and can try again", async (_label, failure) => {
    const api = boardGateway(undefined, { [DELETE]: failure });
    const user = await ask();
    await user.click(confirm());

    const alert = await within(dialog()).findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't delete this task/i);
    expect(alert).not.toHaveTextContent(/boom|failed to fetch/i);
    expect(titleIn("todo", brief.title)).toBeInTheDocument();

    api.routes[DELETE] = noContent;
    await user.click(confirm());
    await gone();
    expect(titleIn("todo", brief.title)).not.toBeInTheDocument();
  });

  it("says so on the board if the sheet was closed meanwhile", async () => {
    const gate = deferred();
    boardGateway(undefined, { [DELETE]: () => gate.promise });
    const user = await ask();
    await user.click(confirm());
    await user.click(button(/^close$/i));
    await gone();

    gate.resolve(serverError());

    expect(await screen.findByRole("alert")).toHaveTextContent(`Couldn't delete “${brief.title}”.`);
    expect(titleIn("todo", brief.title)).toBeInTheDocument();
  });

  it("takes the task off the board if someone else had already deleted it", async () => {
    boardGateway(undefined, { [DELETE]: notFound });
    const user = await ask();
    await user.click(confirm());

    expect(await within(dialog()).findByText("Task not found")).toBeInTheDocument();
    expect(titleIn("todo", brief.title)).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await gone();
  });
});

describe("edits to a task that gets deleted", () => {
  it("doesn't send or complain about an edit that can no longer be saved", async () => {
    // The edit goes out as focus leaves the field, and is refused after the delete.
    const save = deferred();
    const api = boardGateway(undefined, {
      [DELETE]: noContent,
      [PATCH(brief)]: () => save.promise,
    });
    const user = await open();
    await user.type(within(dialog()).getByLabelText(/^title/i), " v2");
    await user.click(button(/^delete task$/i));
    await user.click(confirm());
    await gone();
    save.resolve(notFound());

    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.callsTo(PATCH(brief))).toHaveLength(1);
  });

  it("clears an earlier complaint about it", async () => {
    boardGateway(undefined, { [DELETE]: noContent, [PATCH(brief)]: serverError });
    const user = await open();
    await user.type(within(dialog()).getByLabelText(/^title/i), " v2");
    await user.keyboard("{Escape}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't save the title/i);
    await gone();

    await user.click(opener(brief.title));
    await user.click(button(/^delete task$/i));
    await user.click(confirm());
    await gone();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a task that someone else deleted", () => {
  it("leaves the board, with a reason, when it is moved", async () => {
    boardGateway(undefined, { [PATCH(brief)]: notFound });
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(statusTrigger(brief.title));
    await user.click(screen.getByRole("menuitem", { name: /move to done/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      `“${brief.title}” is no longer there. It may have been deleted`,
    );
    expect(screen.queryByRole("button", { name: brief.title })).not.toBeInTheDocument();
  });

  it("turns into a clear message when it is edited", async () => {
    boardGateway(undefined, { [PATCH(brief)]: notFound });
    const user = await open();
    await user.type(within(dialog()).getByLabelText(/^title/i), " v2");
    await user.tab();

    expect(await within(dialog()).findByText("Task not found")).toBeInTheDocument();
    expect(titleIn("todo", brief.title)).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await gone();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("still closes the sheet if an edit is refused before our own delete is confirmed", async () => {
    const gate = deferred();
    boardGateway(undefined, { [DELETE]: () => gate.promise, [PATCH(brief)]: notFound });
    const user = await open();
    await user.click(button(/^delete task$/i));
    await user.click(confirm());
    await user.type(within(dialog()).getByLabelText(/^title/i), " v2");
    await user.tab();
    await within(dialog()).findByText("Task not found");

    gate.resolve(noContent());

    await gone();
    expect(taskParam()).toBeNull();
  });

  it("replaces the board's old copy with a clear message", async () => {
    boardGateway(undefined, { [GET(brief)]: notFound });
    const user = await open();

    expect(await within(dialog()).findByText("Task not found")).toBeInTheDocument();
    expect(says(dialog(), /may have been deleted/i)).toBe(true);
    expect(within(dialog()).queryByLabelText(/^title/i)).not.toBeInTheDocument();
    expect(titleIn("todo", brief.title)).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await gone();
    expect(titleIn("doing", venue.title)).toBeInTheDocument();
  });
});
