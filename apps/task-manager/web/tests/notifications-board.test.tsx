/**
 * Slice 5: opening a notification while already on that team's board. Only the
 * `?task=` query changes, and the task sheet must open, even for a task the
 * loaded board list doesn't have yet. Surface: see `notifications.test.tsx`.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TeamBoard } from "@/components/board/team-board";
import { AppShell } from "@/components/shell/app-shell";
import { ada, apiError, json } from "./helpers/api";
import { boardGateway, brief, GET, LIST, task, taskList, venue } from "./helpers/board";
import { taskParam, visit } from "./helpers/board-navigation";
import {
  bell,
  inbox,
  markedRead,
  notification,
  NOTIFICATIONS,
  opener,
  queryPanel,
  READ,
  unread,
} from "./helpers/notifications";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

const handed = task(7, "Pack the demo kit", { assigneeId: ada.id });
const newNote = notification(9, handed.title, { taskId: handed.id });
const knownNote = notification(8, brief.title, { taskId: brief.id });

beforeEach(() => visit(`/teams/${TEAM_ID}`));

async function onTheBoard() {
  const gateway = boardGateway([brief, venue], {
    "GET /api/me": () => json(200, ada),
    [NOTIFICATIONS]: () => inbox([newNote, knownNote]),
    [READ(newNote)]: () => markedRead(newNote),
    [READ(knownNote)]: () => markedRead(knownNote),
    [GET(handed)]: () => json(200, handed),
  });
  render(
    <AppShell>
      <TeamBoard teamId={TEAM_ID} />
    </AppShell>,
  );
  await screen.findByText(venue.title);
  await waitFor(() => expect(unread()).toBe(2));
  return { gateway, user: userEvent.setup() };
}

describe("opening a notification on the same board", () => {
  it.each([
    ["already on the board", knownNote, brief],
    ["not in the loaded list", newNote, handed],
  ])("opens the sheet for a task %s", async (_label, note, wanted) => {
    const { gateway, user } = await onTheBoard();

    await user.click(bell());
    await user.click(await waitFor(() => opener(note.payload.taskTitle)));

    expect(await screen.findByRole("dialog", { name: wanted.title })).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/teams/${TEAM_ID}`);
    expect(taskParam()).toBe(wanted.id);
    expect(queryPanel()).not.toBeInTheDocument();
    expect(unread()).toBe(1);
    expect(gateway.callsTo(READ(note))).toHaveLength(1);
    expect(gateway.callsTo(LIST)).toHaveLength(1);
    if (wanted === handed) expect(gateway.callsTo(GET(handed))).toHaveLength(1);
  });

  it.each([
    ["the board still shows", knownNote, brief, false],
    ["the board never had", newNote, handed, false],
    ["whose sheet is already open", knownNote, brief, true],
  ])("says so for a deleted task %s", async (_label, note, deleted, sheetOpen) => {
    const { gateway, user } = await onTheBoard();
    if (sheetOpen) {
      await user.click(screen.getByRole("button", { name: brief.title }));
      await screen.findByRole("dialog", { name: brief.title });
    }
    gateway.routes[GET(deleted)] = () => apiError(404, "NOT_FOUND", "Not found");

    await user.click(bell());
    await user.click(await waitFor(() => opener(note.payload.taskTitle)));

    expect(await screen.findByText("Task not found")).toBeInTheDocument();
    expect(screen.getByText(/may have been deleted/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: deleted.title })).not.toBeInTheDocument();
    expect(unread()).toBe(1);
  });

  // The usual handoff: a task already on screen is assigned to me by someone else.
  it("shows the new assignee of a task the board loaded before the handoff", async () => {
    const { gateway, user } = await onTheBoard();
    // Bo's when the board loaded; mine by the time the notification is opened.
    const reassigned = { ...brief, assigneeId: ada.id, updatedAt: "2026-12-16T09:00:00.000Z" };
    gateway.routes[GET(brief)] = () => json(200, reassigned);
    gateway.routes[LIST] = () => json(200, taskList(reassigned, venue));

    await user.click(bell());
    await user.click(await waitFor(() => opener(brief.title)));
    const sheet = await screen.findByRole("dialog", { name: brief.title });

    await waitFor(() =>
      expect(within(sheet).getByRole("button", { name: /assignee/i })).toHaveAccessibleName(
        /ada fixture/i,
      ),
    );
  });
});
