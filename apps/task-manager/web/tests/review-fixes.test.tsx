/**
 * Behaviour added after the whole-app review: tasks arriving by notification,
 * the shared team nav, the one-person picker, malformed `?task=` ids, pending
 * and read-only copy, and the 404 page. All data is made up.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotFound from "@/app/not-found";
import { TeamBoard } from "@/components/board/team-board";
import { AppShell } from "@/components/shell/app-shell";
import { MeContext } from "@/components/shell/me-context";
import { TeamMembersView } from "@/components/teams/team-members-view";
import { ada, deferred, fakeGateway, json } from "./helpers/api";
import {
  boardGateway,
  brief,
  card,
  CREATE,
  GET,
  loaded,
  MEMBERS,
  opener,
  renderBoard,
  says,
  task,
  titleIn,
  venue,
} from "./helpers/board";
import { visit } from "./helpers/board-navigation";
import { inbox, notification, NOTIFICATIONS } from "./helpers/notifications";
import { bo, member, memberList, team, TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));
afterEach(() => vi.useRealTimers());

describe("a task arriving by notification", () => {
  const handed = task(7, "Pack the demo kit", { assigneeId: ada.id });

  async function poll(wanted: typeof handed) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const gateway = boardGateway([brief, venue], {
      "GET /api/me": () => json(200, ada),
      [NOTIFICATIONS]: () => inbox([]),
    });
    render(
      <AppShell>
        <TeamBoard teamId={TEAM_ID} />
      </AppShell>,
    );
    await screen.findByText(venue.title);

    gateway.routes[NOTIFICATIONS] = () =>
      inbox([notification(9, wanted.title, { taskId: wanted.id })]);
    gateway.routes[GET(wanted)] = () => json(200, wanted);
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    await waitFor(() => expect(gateway.callsTo(GET(wanted))).toHaveLength(1));
  }

  it("adds a task the board didn't have, marked as mine", async () => {
    await poll(handed);

    await waitFor(() => expect(titleIn("todo", handed.title)).toBeInTheDocument());
    expect(says(card(handed.title), /assigned to you/i)).toBe(true);
  });

  it("refreshes a listed task in place, without doubling it", async () => {
    await poll({ ...venue, updatedAt: "2026-12-16T09:00:00.000Z", title: "Book the big venue" });

    await waitFor(() => expect(titleIn("doing", "Book the big venue")).toBeInTheDocument());
    expect(screen.queryByText(venue.title)).not.toBeInTheDocument();
  });

  it("leaves another team's task off the board", async () => {
    const other = { ...handed, teamId: "b0000000-0000-4000-8000-000000000001" };
    await poll(other);
    await act(() => vi.advanceTimersByTimeAsync(50));

    expect(screen.queryByText(other.title)).not.toBeInTheDocument();
  });
});

describe("team nav", () => {
  const links = () => within(screen.getByRole("navigation", { name: "Team" })).getAllByRole("link");
  const names = () => links().map((link) => link.textContent);
  const current = () =>
    links()
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent);

  it("is there on the board before anything has loaded", () => {
    const never = deferred();
    fakeGateway({
      "GET /api/tasks": () => never.promise,
      [MEMBERS]: () => never.promise,
      "GET /api/teams": () => never.promise,
    });
    renderBoard();

    expect(names()).toEqual(["All teams", "Board", "Members"]);
    expect(current()).toEqual(["Board"]);
  });

  it("is the same on the members page, with Members current", () => {
    const never = deferred();
    fakeGateway({ [MEMBERS]: () => never.promise, "GET /api/teams": () => never.promise });
    render(
      <MeContext.Provider value={ada}>
        <TeamMembersView teamId={TEAM_ID} />
      </MeContext.Provider>,
    );

    expect(names()).toEqual(["All teams", "Board", "Members"]);
    expect(current()).toEqual(["Members"]);
  });

  it("tells a non-owner who can add people", async () => {
    fakeGateway({
      [MEMBERS]: () => json(200, memberList(member(bo, "OWNER"), member(ada, "MEMBER"))),
      "GET /api/teams": () => json(200, { items: [team(TEAM_ID, "Night owls", "MEMBER")] }),
    });
    render(
      <MeContext.Provider value={ada}>
        <TeamMembersView teamId={TEAM_ID} />
      </MeContext.Provider>,
    );

    expect(await screen.findByText("Only the owner can add people.")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Members of Night owls | Task Manager"));
  });
});

describe("assignee picker in a team of one", () => {
  async function openPicker(role: "OWNER" | "MEMBER") {
    boardGateway([brief], { [MEMBERS]: () => json(200, memberList(member(ada, role))) });
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(opener(brief.title));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: /assignee/i }));
    return user;
  }

  it("offers the owner the way to add someone, reachable by Tab", async () => {
    const user = await openPicker("OWNER");

    expect(screen.getByText(/only you are in this team/i)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Add a member" });
    expect(link).toHaveAttribute("href", `/teams/${TEAM_ID}/members`);
    await user.tab();
    expect(link).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("combobox", { name: "Search members" })).toHaveFocus();
  });

  const search = () => screen.queryByRole("combobox", { name: "Search members" });
  const trigger = () =>
    within(screen.getByRole("dialog")).getByRole("button", { name: /assignee:/i });

  it("closes only the picker on Escape from the link, back to the trigger", async () => {
    const user = await openPicker("OWNER");

    await user.tab();
    await user.keyboard("{Escape}");

    expect(search()).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it("closes on Shift+Tab from search, stopping at the trigger", async () => {
    const user = await openPicker("OWNER");

    await user.tab({ shift: true });

    expect(search()).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it("closes on Tab onwards from the link, moving on from the trigger", async () => {
    const user = await openPicker("OWNER");
    await user.tab();
    const link = screen.getByRole("link", { name: "Add a member" });
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });

    act(() => void link.dispatchEvent(event));

    expect(search()).not.toBeInTheDocument();
    // Not prevented: the browser goes on to whatever follows the trigger.
    expect(event.defaultPrevented).toBe(false);
    expect(trigger()).toHaveFocus();
  });

  it("leaves Enter on the link to the link, choosing nobody", async () => {
    const user = await openPicker("OWNER");
    await user.tab();
    const link = screen.getByRole("link", { name: "Add a member" });
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });

    act(() => void link.dispatchEvent(event));

    expect(event.defaultPrevented).toBe(false);
    expect(search()).toBeInTheDocument();
  });

  it("closes on Tab from search when there is no link", async () => {
    const user = await openPicker("MEMBER");

    await user.tab();

    expect(search()).not.toBeInTheDocument();
  });

  it("tells a member to ask the owner", async () => {
    await openPicker("MEMBER");

    expect(screen.getByText(/ask the owner/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add a member" })).not.toBeInTheDocument();
  });
});

describe("board details", () => {
  it("says task not found for a malformed ?task= without asking the server", async () => {
    const gateway = boardGateway();
    visit(`/teams/${TEAM_ID}?task=nonsense`);
    renderBoard();

    expect(await screen.findByText("Task not found")).toBeInTheDocument();
    expect(gateway.calls.filter((call) => call.url.pathname.includes("nonsense"))).toEqual([]);
  });

  it("says it is adding the task while the request is out", async () => {
    const never = deferred();
    boardGateway(undefined, { [CREATE]: () => never.promise });
    renderBoard();
    await loaded();

    await userEvent.type(screen.getByRole("textbox", { name: /new task/i }), "Ring Bo{Enter}");

    expect(await screen.findByRole("button", { name: "Adding task" })).toBeInTheDocument();
  });

  it("puts the team's name in the tab title", async () => {
    boardGateway();
    renderBoard();

    await waitFor(() => expect(document.title).toBe("Launch crew | Task Manager"));
  });
});

describe("404 page", () => {
  it("says so and leads to my teams", () => {
    render(<NotFound />);

    expect(screen.getByRole("heading", { name: "We can't find that page" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your teams" })).toHaveAttribute(
      "href",
      "/teams",
    );
  });
});
