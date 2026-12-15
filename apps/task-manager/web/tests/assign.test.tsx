/**
 * Slice 4: assign a task from the sheet (the handoff). Reached through
 * `TeamBoard({ teamId })`; the picker is expected in
 * `components/board/assignee-picker.tsx` (props are the implementer's choice),
 * rendered by the task editor where the read-only assignee is now.
 *
 * PUBLIC SURFACE (a searchable combobox in a popover, not a second dialog)
 *  - Trigger: a `button` in the sheet whose accessible name contains "Assignee"
 *    or "Assign". It shows the current name, or "Unassigned"/"No one".
 *  - Closed, there is no search box or listbox in the DOM (after any exit).
 *  - Open: focus is in a `combobox` (an input) labelled with "search", "find" or
 *    "member", which controls one `listbox` of `option`s and marks the active
 *    one with `aria-activedescendant`.
 *  - One option per team member: name, email and initials. The current
 *    assignee's option has `aria-current="true"` (or says "current"). An option
 *    named "Unassign" clears the task.
 *  - Arrows move, Enter or click chooses, the picker closes and focus returns to
 *    the trigger. Escape closes only the picker. No match says so in text.
 *  - Saving is `POST /api/tasks/:id/assign` with `{ assigneeId }`, never PATCH.
 *    The sheet and ticket change at once and roll back on failure. Errors are a
 *    `role="alert"`; success is announced in a `role="status"` inside the sheet
 *    ("Assigned <title> to <name>"), since the board is behind a modal.
 *  - A ticket assigned to me (and not done) says "assigned to you" in text or
 *    an accessible label.
 */
import { ApiAssignTaskBody, ApiTaskResponse } from "@task-manager/shared/contracts";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ada, apiError, deferred, json, networkFailure, type Call } from "./helpers/api";
import {
  boardGateway,
  brief,
  card,
  invoices,
  loaded,
  MEMBERS,
  opener,
  PATCH,
  patched,
  renderBoard,
  says,
  titleIn,
  venue,
  type Task,
} from "./helpers/board";
import { taskParam, visit } from "./helpers/board-navigation";
import { bo, cy, member, memberList, TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const ASSIGN = (t: { id: string }) => `POST /api/tasks/${t.id}/assign`;

/** What the service would answer to this assignment. */
const assigned = (t: Task, call: Call) =>
  json(
    200,
    ApiTaskResponse.parse({
      ...t,
      ...ApiAssignTaskBody.parse(call.body),
      updatedAt: "2026-12-16T11:00:00.000Z",
    }),
  );

/** Ada (me), Bo and Cy; assigning works unless a test overrides it. */
function gateway(extra: Parameters<typeof boardGateway>[1] = {}) {
  const tasks = [brief, venue, invoices];
  return boardGateway(tasks, {
    [MEMBERS]: () =>
      json(200, memberList(member(ada, "OWNER"), member(bo, "MEMBER"), member(cy, "MEMBER"))),
    ...Object.fromEntries(tasks.map((t) => [ASSIGN(t), (call: Call) => assigned(t, call)])),
    ...extra,
  });
}

const dialog = () => screen.getByRole("dialog");
const trigger = () => within(dialog()).getByRole("button", { name: /assign/i });
const search = () => screen.getByRole("combobox", { name: /search|find|member/i });
const querySearch = () => screen.queryByRole("combobox", { name: /search|find|member/i });
const listbox = () => screen.getByRole("listbox");
const options = () => within(listbox()).queryAllByRole("option");
const option = (name: RegExp) => within(listbox()).getByRole("option", { name });
const active = () => document.getElementById(search().getAttribute("aria-activedescendant") ?? "");

const pickerClosed = () =>
  waitFor(() => {
    expect(querySearch()).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

async function open(name = brief.title) {
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(name));
  await screen.findByRole("dialog");
  return user;
}

type User = ReturnType<typeof userEvent.setup>;

async function openPicker(user: User) {
  await user.click(trigger());
  await screen.findByRole("listbox");
}

async function choose(user: User, name: RegExp) {
  await openPicker(user);
  await user.click(option(name));
}

async function arrowTo(user: User, name: RegExp) {
  for (let i = 0; i <= options().length; i++) {
    if (active() && name.test(active()!.textContent ?? "")) return;
    await user.keyboard("{ArrowDown}");
  }
  throw new Error(`Arrow keys never reached ${String(name)}`);
}

const statusText = () =>
  within(dialog())
    .queryAllByRole("status")
    .map((region) => region.textContent)
    .join(" | ");

const UNASSIGNED = /unassigned|no one|nobody|not assigned/i;
const announcedAssign = /assigned\b.*draft the launch brief.*\bto\b.*cy placeholder/i;

describe("assignee picker: what it offers", () => {
  it("is a button showing the current assignee, with nothing open yet", async () => {
    gateway();
    await open();

    expect(says(trigger(), /bo sample/i)).toBe(true);
    expect(querySearch()).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("lists every member with initials, name and email, plus Unassign", async () => {
    gateway();
    const user = await open();
    await openPicker(user);

    expect(search()).toHaveFocus();
    for (const [person, initials] of [
      [ada, "AF"],
      [bo, "BS"],
      [cy, "CP"],
    ] as const) {
      const item = option(new RegExp(person.name, "i"));
      expect(item).toHaveTextContent(person.email);
      expect(item).toHaveTextContent(initials);
    }
    expect(option(/^unassign\b/i)).toBeInTheDocument();
    expect(options()).toHaveLength(4);
  });

  it("marks the current assignee and no one else", async () => {
    gateway();
    const user = await open();
    await openPicker(user);

    const marked = options().filter(
      (o) => o.getAttribute("aria-current") === "true" || says(o, /\bcurrent/i),
    );
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent(bo.name);
  });

  it.each([
    ["name, ignoring case", "cY pLaCe"],
    ["email", "cy@exam"],
  ])("filters by %s", async (_, typed) => {
    gateway();
    const user = await open();
    await openPicker(user);

    await user.type(search(), typed);

    expect(option(/cy placeholder/i)).toBeInTheDocument();
    expect(within(listbox()).queryByRole("option", { name: /bo sample/i })).not.toBeInTheDocument();
    expect(within(listbox()).queryByRole("option", { name: /ada/i })).not.toBeInTheDocument();
  });

  it("says when nobody matches, and Enter then sends nothing", async () => {
    const api = gateway();
    const user = await open();
    await openPicker(user);

    await user.type(search(), "zzzz");

    expect(screen.queryByRole("option", { name: /sample|placeholder|fixture/i })).toBeNull();
    expect(says(dialog(), /no (one|body|members?|match|matches|people|results)/i)).toBe(true);
    await user.keyboard("{Enter}");
    expect(api.callsTo(ASSIGN(brief))).toHaveLength(0);
  });

  it("starts with an empty search when reopened", async () => {
    gateway();
    const user = await open();
    await openPicker(user);
    await user.type(search(), "cy");
    await user.keyboard("{Escape}");
    await pickerClosed();

    await openPicker(user);

    expect(search()).toHaveValue("");
    expect(option(/bo sample/i)).toBeInTheDocument();
  });
});

describe("assignee picker: keyboard", () => {
  it("opens from the button, filters, selects with Enter and returns focus", async () => {
    const api = gateway();
    const user = await open();
    trigger().focus();

    await user.keyboard("{Enter}");
    await screen.findByRole("listbox");
    expect(search()).toHaveFocus();
    await user.keyboard("cy");
    await arrowTo(user, /cy placeholder/i);
    await user.keyboard("{Enter}");

    await pickerClosed();
    expect(trigger()).toHaveFocus();
    expect(dialog()).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo(ASSIGN(brief))).toHaveLength(1));
    expect(api.callsTo(ASSIGN(brief))[0]!.body).toEqual({ assigneeId: cy.id });
  });

  it("moves the active option with both arrows", async () => {
    gateway();
    const user = await open();
    await openPicker(user);

    await arrowTo(user, /cy placeholder/i);
    const last = active();
    await user.keyboard("{ArrowUp}");

    expect(active()).not.toBeNull();
    expect(active()).not.toBe(last);
    expect(search()).toHaveFocus();
  });

  it("closes only the picker on Escape, then the sheet on a second Escape", async () => {
    const api = gateway();
    const user = await open();
    await openPicker(user);

    await user.keyboard("{Escape}");

    await pickerClosed();
    expect(dialog()).toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(api.callsTo(ASSIGN(brief))).toHaveLength(0);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("assignee picker: edges", () => {
  it("leaves the sheet open on an Escape something else has already used", async () => {
    gateway();
    await open();
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    escape.preventDefault();

    fireEvent(dialog(), escape);
    await new Promise((r) => setTimeout(r, 50));

    expect(taskParam()).toBe(brief.id);
    expect(dialog()).toBeInTheDocument();
  });

  it("does not offer Unassign for a fragment from the middle of the word", async () => {
    const api = gateway();
    const user = await open();
    await openPicker(user);

    await user.type(search(), "ss");

    expect(within(listbox()).queryByRole("option", { name: /^unassign\b/i })).toBeNull();
    await user.keyboard("{Enter}");
    expect(api.callsTo(ASSIGN(brief)).map((c) => c.body)).not.toContainEqual({ assigneeId: null });
  });

  it("goes back to the button on Shift+Tab", async () => {
    gateway();
    const user = await open();
    await openPicker(user);

    await user.tab({ shift: true });

    await pickerClosed();
    expect(trigger()).toHaveFocus();
  });

  it("focuses the panel, not the search field, on a touch screen", async () => {
    gateway();
    const user = await open();
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query === "(pointer: coarse)", media: query }) as MediaQueryList,
    );

    await openPicker(user);

    expect(search()).not.toHaveFocus();
    expect(listbox().parentElement).toHaveFocus();
  });
});

describe("assign: saving", () => {
  it("POSTs the new assignee, never PATCHes, and shows it on sheet and ticket", async () => {
    const api = gateway();
    const user = await open();

    await choose(user, /cy placeholder/i);

    await pickerClosed();
    expect(trigger()).toHaveFocus();
    await waitFor(() => expect(statusText()).toMatch(announcedAssign));
    expect(api.callsTo(ASSIGN(brief)).map((c) => c.body)).toEqual([{ assigneeId: cy.id }]);
    expect(api.callsTo(ASSIGN(brief))[0]!.credentials).toBe("include");
    expect(api.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    expect(says(trigger(), /cy placeholder/i)).toBe(true);
    expect(says(card(brief.title), /cy placeholder/i)).toBe(true);
  });

  it("is optimistic: sheet and ticket change before the server answers", async () => {
    const reply = deferred();
    const api = gateway({ [ASSIGN(brief)]: () => reply.promise });
    const user = await open();

    await choose(user, /cy placeholder/i);

    await waitFor(() => expect(api.callsTo(ASSIGN(brief))).toHaveLength(1));
    expect(says(trigger(), /cy placeholder/i)).toBe(true);
    expect(says(card(brief.title), /cy placeholder/i)).toBe(true);
    expect(says(card(brief.title), /bo sample/i)).toBe(false);
    reply.resolve(assigned(brief, api.callsTo(ASSIGN(brief))[0]!));
    await waitFor(() => expect(statusText()).toMatch(announcedAssign));
  });

  it("keeps the new assignee after closing and reopening the sheet", async () => {
    gateway();
    const user = await open();
    await choose(user, /cy placeholder/i);
    await waitFor(() => expect(statusText()).toMatch(announcedAssign));

    await user.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(says(card(brief.title), /cy placeholder/i)).toBe(true);
    await user.click(opener(brief.title));
    await screen.findByRole("dialog");

    expect(says(trigger(), /cy placeholder/i)).toBe(true);
  });

  it("unassigns with null and announces it", async () => {
    const api = gateway();
    const user = await open();

    await choose(user, /^unassign\b/i);

    await waitFor(() => expect(api.callsTo(ASSIGN(brief))).toHaveLength(1));
    expect(api.callsTo(ASSIGN(brief))[0]!.body).toEqual({ assigneeId: null });
    expect(says(trigger(), UNASSIGNED)).toBe(true);
    expect(says(card(brief.title), UNASSIGNED)).toBe(true);
    await waitFor(() => expect(statusText()).toMatch(/(unassigned|removed)\b/i));
  });

  it("sends nothing when the current assignee is chosen", async () => {
    const api = gateway();
    const user = await open();

    await choose(user, /bo sample/i);

    await pickerClosed();
    expect(trigger()).toHaveFocus();
    expect(api.calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("sends nothing when an unassigned task is unassigned again", async () => {
    const api = gateway();
    const user = await open(invoices.title);
    await openPicker(user);

    const unassign = within(listbox()).queryByRole("option", { name: /^unassign\b/i });
    if (unassign) await user.click(unassign);

    expect(api.calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("is not overwritten by a title edit made while it was in flight", async () => {
    const reply = deferred();
    const api = gateway({
      [ASSIGN(brief)]: () => reply.promise,
      [PATCH(brief)]: (call) => json(200, patched(brief, call)),
    });
    const user = await open();
    await choose(user, /cy placeholder/i);

    const title = within(dialog()).getByLabelText(/^title/i);
    await user.clear(title);
    await user.type(title, "Draft the press kit");
    await user.tab();
    // The assign reply still carries the old title.
    reply.resolve(assigned(brief, api.callsTo(ASSIGN(brief))[0]!));

    await waitFor(() => expect(api.callsTo(PATCH(brief))).toHaveLength(1));
    await waitFor(() => expect(statusText()).toMatch(/assigned|saved/i));
    expect(title).toHaveValue("Draft the press kit");
    expect(titleIn("todo", "Draft the press kit")).toBeInTheDocument();
    expect(says(trigger(), /cy placeholder/i)).toBe(true);
  });

  it("ends on the latest choice when changed twice quickly", async () => {
    const first = deferred();
    let n = 0;
    const api = gateway({
      [ASSIGN(brief)]: (call) => (++n === 1 ? first.promise : assigned(brief, call)),
    });
    const user = await open();

    await choose(user, /cy placeholder/i);
    await choose(user, /^unassign\b/i);
    expect(says(trigger(), UNASSIGNED)).toBe(true);
    first.resolve(apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team"));

    await waitFor(() => expect(api.callsTo(ASSIGN(brief))).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(says(trigger(), UNASSIGNED)).toBe(true);
    expect(says(card(brief.title), UNASSIGNED)).toBe(true);
  });
});

describe("assign: failures roll back", () => {
  it.each([
    [
      "422, not a member",
      () => apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team"),
      [/member|team/i, /someone else|another (person|member|teammate)/i],
    ],
    [
      "502, upstream down",
      () => apiError(502, "UPSTREAM_ERROR", "users service timed out"),
      [/(couldn.t|could not|can.t|unable to) reach/i],
    ],
    ["a network failure", networkFailure, [/(couldn.t|could not|can.t|unable to) reach/i]],
  ])("%s: says what happened and restores the old assignee", async (_, reply, wording) => {
    gateway({ [ASSIGN(brief)]: reply });
    const user = await open();

    await choose(user, /cy placeholder/i);

    const alert = await within(dialog()).findByRole("alert");
    for (const pattern of wording) expect(alert).toHaveTextContent(pattern);
    expect(alert).not.toHaveTextContent(/timed out|failed to fetch/i);
    expect(says(trigger(), /bo sample/i)).toBe(true);
    expect(says(card(brief.title), /bo sample/i)).toBe(true);
    expect(says(card(brief.title), /cy placeholder/i)).toBe(false);
    expect(statusText()).not.toMatch(announcedAssign);
  });

  it("reloads the members after being told someone has left", async () => {
    const api = gateway({
      [ASSIGN(brief)]: () => apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team"),
    });
    const user = await open();
    const before = api.callsTo(MEMBERS).length;

    await choose(user, /cy placeholder/i);

    await waitFor(() => expect(api.callsTo(MEMBERS)).toHaveLength(before + 1));
    expect(dialog()).toBeInTheDocument();
  });

  it("404: says the task is gone and never claims success", async () => {
    gateway({ [ASSIGN(brief)]: () => apiError(404, "NOT_FOUND", "Task not found") });
    const user = await open();

    await choose(user, /cy placeholder/i);

    await waitFor(() =>
      expect(says(document.body, /no longer|gone|removed|deleted|not found/i)).toBe(true),
    );
    expect(says(document.body, announcedAssign)).toBe(false);
    expect(says(document.body, /cy placeholder/i)).toBe(false);
  });

  it("can be tried again with someone else, clearing the error", async () => {
    let n = 0;
    gateway({
      [ASSIGN(brief)]: (call) =>
        ++n === 1
          ? apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team")
          : assigned(brief, call),
    });
    const user = await open();
    await choose(user, /cy placeholder/i);
    await within(dialog()).findByRole("alert");

    await choose(user, /ada fixture/i);

    await waitFor(() => expect(within(dialog()).queryByRole("alert")).not.toBeInTheDocument());
    expect(says(trigger(), /ada fixture/i)).toBe(true);
  });

  it("is still reported on the board if the sheet was closed first", async () => {
    const reply = deferred();
    gateway({ [ASSIGN(brief)]: () => reply.promise });
    const user = await open();
    await choose(user, /cy placeholder/i);
    await user.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    reply.resolve(apiError(502, "UPSTREAM_ERROR", "users service timed out"));

    expect(await screen.findByRole("alert")).toHaveTextContent(brief.title);
    expect(says(card(brief.title), /bo sample/i)).toBe(true);
  });
});

describe("assign: assigned to you", () => {
  const YOURS = /assigned to you/i;
  const mine = () => screen.getByRole("button", { name: "Assigned to me", hidden: true });

  it("marks only tickets assigned to me", async () => {
    gateway();
    renderBoard();
    await loaded();

    expect(says(card(venue.title), YOURS)).toBe(true);
    expect(says(card(brief.title), YOURS)).toBe(false);
    expect(says(card(invoices.title), YOURS)).toBe(false);
  });

  it("adds the marker when I take a task, and removes it if that fails", async () => {
    const reply = deferred();
    gateway({ [ASSIGN(brief)]: () => reply.promise });
    const user = await open();

    await choose(user, /ada fixture/i);
    expect(says(card(brief.title), YOURS)).toBe(true);

    reply.resolve(apiError(502, "UPSTREAM_ERROR", "users service timed out"));
    await within(dialog()).findByRole("alert");
    expect(says(card(brief.title), YOURS)).toBe(false);
  });

  it("removes my ticket from the filtered board when I hand it on, keeping the sheet", async () => {
    gateway();
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(mine());
    await user.click(opener(venue.title));
    await screen.findByRole("dialog");

    await choose(user, /bo sample/i);

    await waitFor(() => expect(titleIn("doing", venue.title)).not.toBeInTheDocument());
    expect(dialog()).toBeInTheDocument();
    expect(says(trigger(), /bo sample/i)).toBe(true);
  });

  it("puts it back under the filter if handing it on fails", async () => {
    const reply = deferred();
    gateway({ [ASSIGN(venue)]: () => reply.promise });
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(mine());
    await user.click(opener(venue.title));
    await screen.findByRole("dialog");
    await choose(user, /bo sample/i);
    await waitFor(() => expect(titleIn("doing", venue.title)).not.toBeInTheDocument());

    reply.resolve(apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team"));

    await waitFor(() => expect(titleIn("doing", venue.title)).toBeInTheDocument());
  });

  it("shows a newly taken task under the filter", async () => {
    gateway();
    const user = await open();
    await choose(user, /ada fixture/i);
    await user.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(mine());

    expect(titleIn("todo", brief.title)).toBeInTheDocument();
  });
});

describe("assign: replies out of step", () => {
  const notMember = () => apiError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not in this team");

  it("is not reverted by an older PATCH reply that arrives afterwards", async () => {
    const reply = deferred();
    const api = gateway({ [PATCH(brief)]: () => reply.promise });
    const user = await open();
    await user.selectOptions(within(dialog()).getByLabelText(/^status/i), "DONE");
    await choose(user, /cy placeholder/i);
    await waitFor(() => expect(statusText()).toMatch(announcedAssign));

    // Still says Bo has it.
    reply.resolve(json(200, patched(brief, api.callsTo(PATCH(brief))[0]!)));
    await waitFor(() => expect(statusText()).toMatch(/saved/i));

    expect(says(trigger(), /cy placeholder/i)).toBe(true);
    expect(says(card(brief.title), /cy placeholder/i)).toBe(true);
    expect(titleIn("done", brief.title)).toBeInTheDocument();
  });

  it.each([
    ["the first fails, the second succeeds", true, /ada fixture/i],
    ["the first succeeds, the second fails", false, /cy placeholder/i],
  ])("two people in quick succession, %s", async (_, firstFails, ends) => {
    const first = deferred();
    let n = 0;
    const api = gateway({
      [ASSIGN(brief)]: (call) =>
        ++n === 1 ? first.promise : firstFails ? assigned(brief, call) : notMember(),
    });
    const user = await open();
    await choose(user, /cy placeholder/i);
    await choose(user, /ada fixture/i);
    expect(says(trigger(), /ada fixture/i)).toBe(true);

    first.resolve(firstFails ? notMember() : assigned(brief, api.callsTo(ASSIGN(brief))[0]!));

    await waitFor(() => expect(api.callsTo(ASSIGN(brief))).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(says(trigger(), ends)).toBe(true);
    expect(says(card(brief.title), ends)).toBe(true);
    expect(within(dialog()).queryAllByRole("alert")).toHaveLength(firstFails ? 0 : 1);
  });
});
