/**
 * A notification means the task changed: the board fetches it again, both when
 * polling finds it and when it is opened for the sheet already showing.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeamBoard } from "@/components/board/team-board";
import { AppShell } from "@/components/shell/app-shell";
import { ada, json } from "./helpers/api";
import { boardGateway, brief, GET, says, card, venue } from "./helpers/board";
import { visit } from "./helpers/board-navigation";
import {
  bell,
  inbox,
  markedRead,
  notification,
  NOTIFICATIONS,
  opener,
  READ,
  unread,
} from "./helpers/notifications";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

const note = notification(8, brief.title, { taskId: brief.id });
const reassigned = { ...brief, assigneeId: ada.id, updatedAt: "2026-12-16T09:00:00.000Z" };

beforeEach(() => visit(`/teams/${TEAM_ID}`));
afterEach(() => vi.useRealTimers());

async function onTheBoard(first = inbox) {
  const gateway = boardGateway([brief, venue], {
    "GET /api/me": () => json(200, ada),
    [NOTIFICATIONS]: () => first([]),
    [READ(note)]: () => markedRead(note),
  });
  render(
    <AppShell>
      <TeamBoard teamId={TEAM_ID} />
    </AppShell>,
  );
  await screen.findByText(venue.title);
  return gateway;
}

describe("a task that changed elsewhere", () => {
  it("is updated on the board when polling brings its notification", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gateway = await onTheBoard();
    expect(says(card(brief.title), /ada fixture/i)).toBe(false);

    gateway.routes[NOTIFICATIONS] = () => inbox([note]);
    gateway.routes[GET(brief)] = () => json(200, reassigned);
    await act(() => vi.advanceTimersByTimeAsync(15_000));

    await waitFor(() => expect(says(card(brief.title), /ada fixture/i)).toBe(true));
  });

  it("keeps what is being typed when polling updates the open task", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gateway = await onTheBoard();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: brief.title }));
    const sheet = await screen.findByRole("dialog", { name: brief.title });
    const title = within(sheet).getByRole("textbox", { name: /title/i });
    await user.type(title, " today");

    gateway.routes[NOTIFICATIONS] = () => inbox([note]);
    gateway.routes[GET(brief)] = () => json(200, reassigned);
    await act(() => vi.advanceTimersByTimeAsync(15_000));

    await waitFor(() =>
      expect(
        within(sheet).getByRole("button", { name: /assignee/i, hidden: true }),
      ).toHaveAccessibleName(/ada fixture/i),
    );
    expect(title).toHaveValue(`${brief.title} today`);
  });

  it("is updated in its open sheet when its notification is opened", async () => {
    const gateway = await onTheBoard(() => inbox([note]));
    await waitFor(() => expect(unread()).toBe(1));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: brief.title }));
    const sheet = await screen.findByRole("dialog", { name: brief.title });

    gateway.routes[GET(brief)] = () => json(200, reassigned);
    // The sheet is modal, so the bell is only reachable as a hidden element.
    await user.click(bell());
    await user.click(await waitFor(() => opener(brief.title)));

    await waitFor(() =>
      expect(
        within(sheet).getByRole("button", { name: /assignee/i, hidden: true }),
      ).toHaveAccessibleName(/ada fixture/i),
    );
  });
});
