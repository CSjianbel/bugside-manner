/**
 * Public surface under test: `components/board/team-board.tsx`
 *
 *   export function TeamBoard(props: { teamId: string }): JSX    // client component
 *
 * `app/(app)/teams/[teamId]/page.tsx` renders it in place of the placeholder
 * (`useSearchParams` needs a <Suspense> boundary around it). It reads `useMe()`.
 *
 * DATA: one `GET /api/tasks?teamId=<id>` and one `GET /api/teams/<id>/members`
 * (names joined client-side). `GET /api/teams` may be used for the heading
 * (`useTeamName`). It links to `/teams/<id>/members`.
 *
 * DECISIONS
 *  - Columns are regions (`<section aria-labelledby>`) whose names start with
 *    "To do", "In progress", "Done" (a count may follow). Each task is a
 *    `listitem` in its column, in API order.
 *  - A card has a button or link whose accessible name is EXACTLY the title
 *    (opens the task), and a status button (`aria-haspopup="menu"`, the
 *    existing `Menu` fits) whose items name the target status. The current
 *    status may be left out. The assignee's name is on the card as text or as
 *    an aria-label/title/alt.
 *  - Drag: the card `li` (or an element in it) has `draggable="true"`; native
 *    dragstart/dragover/drop, the column region (or inside it) accepts drops.
 *  - Filter: CLIENT-SIDE on the loaded list (no refetch). A button named
 *    "Assigned to me" with `aria-pressed`.
 *  - Create: an input labelled "New task" (or "Task title"/"Add a task") and a
 *    button "Add task"/"Create task". Sends `{ teamId, title }` only, trimmed.
 */
import { ApiCreateTaskBody } from "@task-manager/shared/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, deferred, json, networkFailure } from "./helpers/api";
import {
  boardGateway,
  brief,
  card,
  cards,
  column,
  CREATE,
  invoices,
  LIST,
  loaded,
  MEMBERS,
  opener,
  PATCH,
  patched,
  renderBoard,
  says,
  serverError,
  statusTrigger,
  task,
  taskList,
  titleIn,
  truncatedList,
  venue,
} from "./helpers/board";
import { visit } from "./helpers/board-navigation";
import { bo, TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const newTaskInput = () =>
  screen.getByLabelText(/new task|task title|add a task/i, { selector: "input, textarea" });
const addButton = () => screen.getByRole("button", { name: /^(add|create)( task)?$/i });

const chooseStatus = async (title: string, status: RegExp) => {
  const user = userEvent.setup();
  await user.click(statusTrigger(title));
  await user.click(screen.getByRole("menuitem", { name: status }));
};

describe("board: loading and showing tasks", () => {
  it("shows loading, then the tasks grouped in three columns", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [LIST]: () => gate.promise });
    renderBoard();

    expect(
      screen.queryByRole("status") ??
        screen.queryByRole("progressbar") ??
        screen.queryByText(/loading/i),
    ).toBeInTheDocument();

    gate.resolve(json(200, taskList(brief, venue, invoices)));
    await loaded();

    expect(titleIn("todo", brief.title)).toBeInTheDocument();
    expect(titleIn("doing", venue.title)).toBeInTheDocument();
    expect(titleIn("done", invoices.title)).toBeInTheDocument();
    expect(cards("todo")).toHaveLength(1);
    expect(api.callsTo(LIST)[0]!.url.searchParams.get("teamId")).toBe(TEAM_ID);
    expect(api.callsTo(LIST)).toHaveLength(1);
    expect(api.callsTo(MEMBERS)).toHaveLength(1);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toContain(
      `/teams/${TEAM_ID}/members`,
    );
  });

  it("joins the assignee's name onto the card", async () => {
    boardGateway();
    renderBoard();
    await loaded();
    await waitFor(() => expect(says(card(brief.title), /Bo Sample/)).toBe(true));
    expect(says(card(invoices.title), /Bo Sample|Ada Fixture/)).toBe(false);
  });

  it("copes with an assignee who isn't in the member list, without showing the id", async () => {
    const ghost = "f0000000-0000-4000-8000-000000000001";
    boardGateway([brief, task(4, "Orphaned chore", { assigneeId: ghost })]);
    renderBoard();
    await screen.findByText("Orphaned chore");
    expect(says(document.body, new RegExp(ghost))).toBe(false);
  });

  it("keeps all three columns and the create field when there are no tasks", async () => {
    boardGateway([]);
    renderBoard();
    await waitFor(() => expect(column("todo")).toBeInTheDocument());
    for (const key of ["todo", "doing", "done"] as const) expect(column(key)).toBeInTheDocument();
    expect(newTaskInput()).toBeInTheDocument();
    // An empty column may hold a placeholder line, but no task (no status menu).
    for (const key of ["todo", "doing", "done"] as const) {
      expect(column(key).querySelector('[aria-haspopup="menu"]')).toBeNull();
    }
  });

  it("says the team wasn't found or you're not a member, on 404", async () => {
    const notFound = () => apiError(404, "NOT_FOUND", "Team not found");
    boardGateway([], { [LIST]: notFound, [MEMBERS]: notFound });
    renderBoard();

    await waitFor(() => expect(says(document.body, /not found/i)).toBe(true));
    expect(says(document.body, /not a member/i)).toBe(true);
    expect(screen.getByRole("link", { name: /teams/i })).toHaveAttribute("href", "/teams");
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("offers a retry after %s", async (_name, failure) => {
    const api = boardGateway(undefined, { [LIST]: failure });
    renderBoard();

    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent(/boom|stack|failed to fetch/i);

    api.routes[LIST] = () => json(200, taskList(brief));
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    await loaded();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("board: a team with more tasks than the list returns", () => {
  const olderHidden = () => screen.queryByText(/older ones aren't shown/i);

  it("says older tasks aren't shown, and keeps saying so after a change", async () => {
    const made = task(9, "Send the invites", { createdAt: "2026-12-16T09:00:00.000Z" });
    boardGateway(undefined, {
      [LIST]: () => json(200, truncatedList(brief, venue, invoices)),
      [CREATE]: () => json(201, made),
    });
    renderBoard();
    await loaded();
    expect(olderHidden()).toBeInTheDocument();

    await userEvent.type(newTaskInput(), `${made.title}{Enter}`);
    await waitFor(() => expect(titleIn("todo", made.title)).toBeInTheDocument());
    await chooseStatus(brief.title, /done/i);
    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());

    expect(olderHidden()).toBeInTheDocument();
  });

  it("says nothing when every task is on the board", async () => {
    boardGateway();
    renderBoard();
    await loaded();
    expect(olderHidden()).not.toBeInTheDocument();
  });

  it("puts an older task opened by link below the newer ones", async () => {
    const newer = task(6, "Order the banners", { createdAt: "2026-12-14T09:00:00.000Z" });
    const older = task(7, "Pick a date", { createdAt: "2026-12-01T09:00:00.000Z" });
    boardGateway([brief, newer, older], {
      [LIST]: () => json(200, truncatedList(brief, newer)),
    });
    visit(`/teams/${TEAM_ID}?task=${older.id}`);
    renderBoard();

    await waitFor(() => expect(titleIn("todo", older.title)).toBeInTheDocument());
    const order = cards("todo").map((item) =>
      [brief, newer, older].map((t) => t.title).find((title) => item.textContent?.includes(title)),
    );
    // To do shows the newest on top.
    expect(order).toEqual([newer.title, brief.title, older.title]);
  });
});

describe("board: inline create", () => {
  const made = task(9, "Send the invites");

  it("creates a task that appears in To do, and clears the input", async () => {
    const api = boardGateway(undefined, { [CREATE]: () => json(201, made) });
    renderBoard();
    await loaded();

    await userEvent.type(newTaskInput(), "  Send the invites  {Enter}");

    await waitFor(() => expect(titleIn("todo", made.title)).toBeInTheDocument());
    expect(api.callsTo(CREATE)).toHaveLength(1);
    expect(api.callsTo(CREATE)[0]!.body).toEqual({ teamId: TEAM_ID, title: "Send the invites" });
    expect(newTaskInput()).toHaveValue("");
    expect(cards("todo")).toHaveLength(2);
    expect(api.callsTo(LIST)).toHaveLength(1);
  });

  it.each(["", "   "])("rejects the title %j without a request", async (title) => {
    const api = boardGateway();
    renderBoard();
    await loaded();

    if (title) await userEvent.type(newTaskInput(), title);
    await userEvent.click(addButton());

    expect(await screen.findByText(/enter a title/i)).toBeInTheDocument();
    expect(newTaskInput()).toHaveAttribute("aria-invalid", "true");
    expect(api.callsTo(CREATE)).toHaveLength(0);
  });

  it("never sends a title over 200 characters", async () => {
    const api = boardGateway(undefined, { [CREATE]: () => json(201, made) });
    renderBoard();
    await loaded();

    await userEvent.click(newTaskInput());
    await userEvent.paste("x".repeat(201));
    await userEvent.click(addButton());

    for (const call of api.callsTo(CREATE)) {
      expect(ApiCreateTaskBody.safeParse(call.body).success).toBe(true);
    }
  });

  it("shows a pending state and sends only once", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [CREATE]: () => gate.promise });
    renderBoard();
    await loaded();

    await userEvent.type(newTaskInput(), made.title);
    const button = addButton();
    await userEvent.click(button);

    await waitFor(() =>
      expect(
        button.hasAttribute("disabled") || button.getAttribute("aria-disabled") === "true",
      ).toBe(true),
    );
    await userEvent.click(button);
    await userEvent.type(newTaskInput(), "{Enter}");
    expect(api.callsTo(CREATE)).toHaveLength(1);

    gate.resolve(json(201, made));
    await waitFor(() => expect(titleIn("todo", made.title)).toBeInTheDocument());
  });

  it("shows the API's field error and keeps what was typed", async () => {
    boardGateway(undefined, {
      [CREATE]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", { title: ["That title won't do"] }),
    });
    renderBoard();
    await loaded();

    await userEvent.type(newTaskInput(), "Odd title{Enter}");

    expect(await screen.findByText(/that title won't do/i)).toBeInTheDocument();
    expect(newTaskInput()).toHaveValue("Odd title");
    expect(newTaskInput()).toHaveAttribute("aria-invalid", "true");
  });

  it("reports a failed create and keeps what was typed", async () => {
    boardGateway(undefined, { [CREATE]: serverError });
    renderBoard();
    await loaded();

    await userEvent.type(newTaskInput(), "Odd title{Enter}");

    expect(await screen.findByRole("alert")).not.toHaveTextContent(/boom/);
    expect(newTaskInput()).toHaveValue("Odd title");
    expect(cards("todo")).toHaveLength(1);
  });
});

describe("board: changing status", () => {
  it("moves the card before the server answers, patching only the status", async () => {
    const gate = deferred();
    const api = boardGateway(undefined, { [PATCH(brief)]: () => gate.promise });
    renderBoard();
    await loaded();

    await chooseStatus(brief.title, /in progress/i);

    await waitFor(() => expect(titleIn("doing", brief.title)).toBeInTheDocument());
    await waitFor(() => expect(titleIn("todo", brief.title)).not.toBeInTheDocument());
    expect(api.callsTo(PATCH(brief))).toHaveLength(1);
    expect(api.callsTo(PATCH(brief))[0]!.body).toEqual({ status: "IN_PROGRESS" });

    gate.resolve(json(200, patched(brief, api.callsTo(PATCH(brief))[0]!)));
    await waitFor(() => expect(titleIn("doing", brief.title)).toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("works with the keyboard alone and doesn't drop focus", async () => {
    const api = boardGateway();
    renderBoard();
    await loaded();
    const user = userEvent.setup();

    statusTrigger(brief.title).focus();
    await user.keyboard("{Enter}");
    for (let i = 0; i < 3 && !/done/i.test(document.activeElement?.textContent ?? ""); i++) {
      await user.keyboard("{ArrowDown}");
    }
    expect(document.activeElement).toHaveAccessibleName(/done/i);
    await user.keyboard("{Enter}");

    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());
    expect(api.callsTo(PATCH(brief))[0]!.body).toEqual({ status: "DONE" });
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("rolls back with a message after %s", async (_name, failure) => {
    boardGateway(undefined, { [PATCH(brief)]: failure });
    renderBoard();
    await loaded();

    await chooseStatus(brief.title, /done/i);

    const alert = await screen.findByRole("alert");
    expect(alert).not.toHaveTextContent(/boom|failed to fetch/i);
    await waitFor(() => expect(titleIn("todo", brief.title)).toBeInTheDocument());
    await waitFor(() => expect(titleIn("done", brief.title)).not.toBeInTheDocument());
  });

  it("rolls back only the task that failed", async () => {
    const gate = deferred();
    boardGateway(undefined, { [PATCH(brief)]: () => gate.promise });
    renderBoard();
    await loaded();

    await chooseStatus(brief.title, /done/i);
    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());
    await chooseStatus(venue.title, /done/i);
    await waitFor(() => expect(titleIn("done", venue.title)).toBeInTheDocument());

    gate.resolve(serverError());

    await waitFor(() => expect(titleIn("todo", brief.title)).toBeInTheDocument());
    expect(titleIn("done", venue.title)).toBeInTheDocument();
    expect(titleIn("done", invoices.title)).toBeInTheDocument();
  });

  it("moves a card by drag and drop", async () => {
    const api = boardGateway();
    renderBoard();
    await loaded();

    const item = card(brief.title);
    const source = item.matches('[draggable="true"]')
      ? item
      : item.querySelector('[draggable="true"]')!;
    expect(source).not.toBeNull();
    const store = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? "",
      setDragImage: () => {},
      get types() {
        return [...store.keys()];
      },
      effectAllowed: "all",
      dropEffect: "move",
    };
    const target = within(column("done")).queryByRole("list") ?? column("done");

    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragEnter(target, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
    fireEvent.dragEnd(source, { dataTransfer });

    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());
    expect(api.callsTo(PATCH(brief)).map((c) => c.body)).toEqual([{ status: "DONE" }]);
  });
});

describe("board: assigned to me", () => {
  const toggle = () => screen.getByRole("button", { name: /assigned to me/i });

  it("filters the loaded tasks and back, with a pressed state", async () => {
    const api = boardGateway();
    renderBoard();
    await loaded();
    expect(toggle()).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(toggle());

    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.queryByText(brief.title)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(invoices.title)).not.toBeInTheDocument());
    expect(opener(venue.title)).toBeInTheDocument();
    expect(api.callsTo(LIST)).toHaveLength(1);

    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    await loaded();
  });

  it("explains an empty result", async () => {
    boardGateway([task(1, brief.title, { assigneeId: bo.id })]);
    renderBoard();
    await loaded();

    await userEvent.click(toggle());

    await waitFor(() => expect(screen.queryByText(brief.title)).not.toBeInTheDocument());
    expect(
      screen.getAllByText(/(nothing|no tasks?|none)\b.*assigned to you/i).length,
    ).toBeGreaterThan(0);
  });
});
