/**
 * Public surface under test: the task detail sheet, reached through
 * `TeamBoard({ teamId })`. It lives in `components/board/task-sheet.tsx`; its
 * props are the implementer's choice.
 *
 * DECISIONS
 *  - URL is the state: `/teams/<teamId>?task=<taskId>` shows the sheet; opening
 *    a card sets the param, closing removes it (`router` or `window.history`).
 *    A task missing from the list is loaded with `GET /api/tasks/:id`. A task
 *    of another team is never added to this board's columns.
 *  - The sheet is an element with `role="dialog"`, `aria-modal="true"` and an
 *    accessible name. Don't rely on native `<dialog>.showModal()` (jsdom lacks
 *    it): move focus in, trap Tab, close on Escape, and return focus to the
 *    card's title button.
 *  - Fields: inputs labelled "Title", "Description", "Due date" (type="date"),
 *    and a native <select> labelled "Status" with values TODO, IN_PROGRESS, DONE.
 *  - Assignee is read-only text: "Assignee" plus the name, or
 *    "Unassigned"/"No one"/"Not assigned".
 *  - A close button named "Close".
 *  - Title and description save on blur, due date on change or blur, status on
 *    change. Closing (button or Escape) saves a pending edit. Each save PATCHes
 *    only the changed field; unchanged values send nothing. A status region or
 *    text says "Saving" then "Saved"; failures use `role="alert"` and either
 *    keep the typed text or restore the old value (text is kept for title and
 *    description; status is rolled back).
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, deferred, json, networkFailure } from "./helpers/api";
import {
  boardGateway,
  brief,
  GET,
  invoices,
  loaded,
  opener,
  PATCH,
  patched,
  renderBoard,
  says,
  serverError,
  task,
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

const dialog = () => screen.getByRole("dialog");
const field = (label: RegExp) =>
  within(dialog()).getByLabelText(label, { selector: "input, textarea, select" });
const title = () => field(/^title/i);
const description = () => field(/^description/i);
const dueDate = () => field(/due/i);
const status = () => field(/^status/i);

async function open(name = brief.title) {
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(name));
  await screen.findByRole("dialog");
  return user;
}

const bodies = (api: ReturnType<typeof boardGateway>, t = brief) =>
  api.callsTo(PATCH(t)).map((call) => call.body);

const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("task sheet: opening and closing", () => {
  it("shows the task, puts it in the URL and moves focus inside", async () => {
    boardGateway();
    await open();

    expect(taskParam()).toBe(brief.id);
    expect(dialog()).toHaveAttribute("aria-modal", "true");
    expect(dialog()).toHaveAccessibleName();
    expect(title()).toHaveValue(brief.title);
    expect(description()).toHaveValue("Two pages at most.");
    expect(dueDate()).toHaveValue("2026-12-20");
    expect(status()).toHaveValue("TODO");
    await waitFor(() => expect(says(dialog(), /Bo Sample/)).toBe(true));
    expect(says(dialog(), /assignee/i)).toBe(true);
    expect(within(dialog()).queryByRole("combobox", { name: /assign/i })).not.toBeInTheDocument();
    await waitFor(() => expect(dialog()).toContainElement(document.activeElement as HTMLElement));
  });

  it("says when nobody is assigned, with empty optional fields", async () => {
    boardGateway();
    await open(invoices.title);
    expect(says(dialog(), /unassigned|no one|nobody|not assigned/i)).toBe(true);
    expect(description()).toHaveValue("");
    expect(dueDate()).toHaveValue("");
  });

  it("keeps Tab inside the sheet", async () => {
    boardGateway();
    const user = await open();
    for (let i = 0; i < 10; i++) {
      await user.tab();
      expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    }
    await user.tab({ shift: true });
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
  });

  it.each(["Escape", "the close button"])(
    "closes with %s, clears the URL and returns focus",
    async (how) => {
      const api = boardGateway();
      const user = await open();

      if (how === "Escape") await user.keyboard("{Escape}");
      else await user.click(within(dialog()).getByRole("button", { name: /close/i }));

      await gone();
      expect(taskParam()).toBeNull();
      await waitFor(() => expect(opener(brief.title)).toHaveFocus());
      expect(bodies(api)).toEqual([]);
    },
  );
});

describe("task sheet: deep links", () => {
  it("opens the task named in the URL", async () => {
    boardGateway();
    visit(`/teams/${TEAM_ID}?task=${venue.id}`);
    renderBoard();

    await screen.findByRole("dialog");
    await waitFor(() => expect(title()).toHaveValue(venue.title));
    await userEvent.click(within(dialog()).getByRole("button", { name: /close/i }));
    await gone();
    expect(taskParam()).toBeNull();
  });

  it("loads a task that isn't in the list", async () => {
    const late = task(7, "Added a moment ago");
    const api = boardGateway(undefined, { [GET(late)]: () => json(200, late) });
    visit(`/teams/${TEAM_ID}?task=${late.id}`);
    renderBoard();

    await screen.findByRole("dialog");
    await waitFor(() => expect(title()).toHaveValue(late.title));
    expect(api.callsTo(GET(late))).toHaveLength(1);
  });

  it("doesn't add another team's task to this board", async () => {
    const other = task(8, "Belongs elsewhere", {
      teamId: "b0000000-0000-4000-8000-000000000001",
    });
    const api = boardGateway(undefined, { [GET(other)]: () => json(200, other) });
    visit(`/teams/${TEAM_ID}?task=${other.id}`);
    renderBoard();

    await screen.findByText(brief.title);
    await waitFor(() => expect(api.callsTo(GET(other))).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(titleIn("todo", other.title)).not.toBeInTheDocument();
  });

  it.each([
    ["a missing task", task(6, "Gone").id, apiError(404, "NOT_FOUND", "Task not found")],
    ["a malformed id", "nonsense", apiError(400, "VALIDATION_FAILED", "Invalid id")],
  ])("says task not found for %s", async (_name, id, response) => {
    boardGateway(undefined, { [`GET /api/tasks/${id}`]: () => response.clone() });
    visit(`/teams/${TEAM_ID}?task=${id}`);
    renderBoard();

    await waitFor(() => expect(says(document.body, /task (was )?not found/i)).toBe(true));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(taskParam()).toBeNull());
    expect(screen.getByText(brief.title)).toBeInTheDocument();
  });

  it("offers a retry when the task can't be loaded", async () => {
    const late = task(7, "Added a moment ago");
    const api = boardGateway(undefined, { [GET(late)]: serverError });
    visit(`/teams/${TEAM_ID}?task=${late.id}`);
    renderBoard();

    await screen.findByRole("alert");
    api.routes[GET(late)] = () => json(200, late);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(title()).toHaveValue(late.title));
  });
});

describe("task sheet: saving", () => {
  it("saves the title on blur, showing saving then saved", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [PATCH(brief)]: () => gate.promise });
    const user = await open();

    await user.clear(title());
    await user.type(title(), "  Draft the press note ");
    expect(bodies(api)).toEqual([]);
    await user.tab();

    await waitFor(() => expect(says(dialog(), /saving/i)).toBe(true));
    expect(bodies(api)).toEqual([{ title: "Draft the press note" }]);

    gate.resolve(json(200, patched(brief, api.callsTo(PATCH(brief))[0]!)));
    await waitFor(() => expect(says(dialog(), /saved/i)).toBe(true));
    await waitFor(() => expect(titleIn("todo", "Draft the press note")).toBeInTheDocument());
  });

  it("sends nothing when nothing changed", async () => {
    const api = boardGateway();
    const user = await open();
    await user.click(title());
    await user.click(description());
    await user.click(dueDate());
    await user.tab();
    await user.click(title());
    await user.type(title(), " ");
    await user.tab();
    expect(bodies(api)).toEqual([]);
  });

  it.each(["", "   "])("refuses the title %j", async (value) => {
    const api = boardGateway();
    const user = await open();

    await user.clear(title());
    if (value) await user.type(title(), value);
    await user.tab();

    await waitFor(() => expect(says(dialog(), /enter a title/i)).toBe(true));
    expect(title()).toHaveAttribute("aria-invalid", "true");
    expect(bodies(api)).toEqual([]);
    expect(titleIn("todo", brief.title)).toBeInTheDocument();
  });

  it("clears the description and due date with null", async () => {
    const api = boardGateway();
    const user = await open();

    await user.clear(description());
    await user.tab();
    await waitFor(() => expect(bodies(api)).toEqual([{ description: null }]));

    fireEvent.change(dueDate(), { target: { value: "" } });
    fireEvent.blur(dueDate());
    await waitFor(() => expect(bodies(api)).toEqual([{ description: null }, { dueDate: null }]));
  });

  it("saves a new due date once", async () => {
    const api = boardGateway();
    await open();

    fireEvent.change(dueDate(), { target: { value: "2026-12-24" } });
    fireEvent.blur(dueDate());

    await waitFor(() => expect(says(dialog(), /saved/i)).toBe(true));
    expect(bodies(api)).toEqual([{ dueDate: "2026-12-24" }]);
  });

  it("saves status on change and moves the card", async () => {
    const api = boardGateway();
    const user = await open();

    await user.selectOptions(status(), "DONE");

    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());
    expect(bodies(api)).toEqual([{ status: "DONE" }]);
  });

  it.each(["Escape", "the close button"])("keeps an edit when closed with %s", async (how) => {
    const api = boardGateway();
    const user = await open();

    await user.clear(description());
    await user.type(description(), "One page.");
    if (how === "Escape") await user.keyboard("{Escape}");
    else await user.click(within(dialog()).getByRole("button", { name: /close/i }));

    await gone();
    await waitFor(() => expect(bodies(api)).toEqual([{ description: "One page." }]));
    await user.click(opener(brief.title));
    expect(description()).toHaveValue("One page.");
  });

  it("doesn't overwrite what is being typed when an earlier save returns", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [PATCH(brief)]: () => gate.promise });
    const user = await open();

    await user.type(title(), " v2");
    await user.click(description());
    await user.type(description(), " Soon.");
    gate.resolve(json(200, patched(brief, api.callsTo(PATCH(brief))[0]!)));
    await new Promise((r) => setTimeout(r, 50));

    expect(description()).toHaveValue("Two pages at most. Soon.");
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("keeps the typed text and says so after %s", async (_name, failure) => {
    boardGateway(undefined, { [PATCH(brief)]: failure });
    const user = await open();

    await user.clear(description());
    await user.type(description(), "Important words.");
    await user.tab();

    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent(/boom|failed to fetch/i);
    expect(description()).toHaveValue("Important words.");
    // No success note left over ("Saved"); "couldn't be saved" in the alert is fine.
    expect(within(dialog()).queryByText(/^(all changes )?saved\.?$/i)).not.toBeInTheDocument();
  });

  it("shows the API's field error", async () => {
    boardGateway(undefined, {
      [PATCH(brief)]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", { title: ["That title won't do"] }),
    });
    const user = await open();

    await user.type(title(), "!");
    await user.tab();

    await waitFor(() => expect(says(dialog(), /that title won't do/i)).toBe(true));
    expect(title()).toHaveValue(`${brief.title}!`);
  });

  it("rolls back a failed status change", async () => {
    boardGateway(undefined, { [PATCH(brief)]: serverError });
    const user = await open();

    await user.selectOptions(status(), "DONE");

    await screen.findByRole("alert");
    await waitFor(() => expect(status()).toHaveValue("TODO"));
    expect(titleIn("todo", brief.title)).toBeInTheDocument();
    expect(titleIn("done", brief.title)).not.toBeInTheDocument();
  });
});
