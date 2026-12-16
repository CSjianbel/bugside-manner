/**
 * Slice 5: a task is fetched again when opened. That reply must not undo, or be
 * undone by, an assign or edit the user makes while it is on its way.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ada, apiError, deferred, json } from "./helpers/api";
import { boardGateway, brief, GET, loaded, opener, renderBoard } from "./helpers/board";
import { visit } from "./helpers/board-navigation";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const ASSIGN = `POST /api/tasks/${brief.id}/assign`;
/** Someone else's rename, made after the board loaded. Bo still has the task. */
const renamed = {
  ...brief,
  title: "Draft the launch memo",
  updatedAt: "2026-12-16T09:00:00.000Z",
};
const assigned = { ...renamed, assigneeId: ada.id, updatedAt: "2026-12-16T09:05:00.000Z" };

async function openBrief() {
  const refetch = deferred();
  const save = deferred();
  const gateway = boardGateway(undefined, {
    [GET(brief)]: () => refetch.promise,
    [ASSIGN]: () => save.promise,
  });
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(brief.title));
  await screen.findByRole("dialog");
  await waitFor(() => expect(gateway.callsTo(GET(brief))).toHaveLength(1));
  return { gateway, user, refetch, save };
}

const sheet = () => screen.getByRole("dialog");
const title = () => within(sheet()).getByLabelText(/^title/i);
const assignee = () => within(sheet()).getByRole("button", { name: /assignee/i });
const reply = (to: ReturnType<typeof deferred>, response: Response) =>
  act(async () => {
    to.resolve(response);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function assignToMe(user: ReturnType<typeof userEvent.setup>) {
  await user.click(assignee());
  await user.click(await screen.findByRole("option", { name: /ada fixture/i }));
  expect(assignee()).toHaveAccessibleName(/ada fixture/i);
}

describe("a refresh that returns while a change is pending", () => {
  it("keeps the pending assignee and takes the other fresh fields", async () => {
    const { user, refetch, save } = await openBrief();
    await assignToMe(user);

    await reply(refetch, json(200, renamed));
    expect(assignee()).toHaveAccessibleName(/ada fixture/i);
    expect(title()).toHaveValue(renamed.title);

    await reply(save, json(200, assigned));
    expect(assignee()).toHaveAccessibleName(/ada fixture/i);
    expect(title()).toHaveValue(renamed.title);
  });

  it("rolls a refused assign back to what the server has now", async () => {
    const { user, refetch, save } = await openBrief();
    await assignToMe(user);

    await reply(refetch, json(200, renamed));
    await reply(save, apiError(500, "INTERNAL", "boom"));

    expect(assignee()).toHaveAccessibleName(/bo sample/i);
    expect(title()).toHaveValue(renamed.title);
  });

  it("ignores an older copy that arrives after the assign was saved", async () => {
    const { user, refetch, save } = await openBrief();
    await assignToMe(user);

    await reply(save, json(200, assigned));
    await reply(refetch, json(200, renamed));

    expect(assignee()).toHaveAccessibleName(/ada fixture/i);
  });

  it("does not overwrite a title still being typed", async () => {
    const { user, refetch } = await openBrief();
    await user.clear(title());
    await user.type(title(), "My own wording");

    await reply(refetch, json(200, renamed));

    expect(title()).toHaveValue("My own wording");
  });
});
