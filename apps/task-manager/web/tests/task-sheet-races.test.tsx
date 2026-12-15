/**
 * Saves that fail late, fail beside each other, or are overtaken by newer ones.
 * All data is made up.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deferred } from "./helpers/api";
import {
  boardGateway,
  brief,
  loaded,
  opener,
  PATCH,
  renderBoard,
  serverError,
  titleIn,
} from "./helpers/board";
import { visit } from "./helpers/board-navigation";
import { TEAM_ID } from "./helpers/teams";

vi.mock(
  "next/navigation",
  async () => (await import("./helpers/board-navigation")).navigationModule,
);

beforeEach(() => visit(`/teams/${TEAM_ID}`));

const dialog = () => screen.getByRole("dialog");
const title = () => within(dialog()).getByLabelText("Title");
const description = () => within(dialog()).getByLabelText("Description");
const status = () => within(dialog()).getByLabelText("Status");
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const settle = () => new Promise((r) => setTimeout(r, 30));

async function open() {
  renderBoard();
  await loaded();
  const user = userEvent.setup();
  await user.click(opener(brief.title));
  return user;
}

const close = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.keyboard("{Escape}");
  await gone();
};

/** The first PATCH waits to be answered; later ones succeed. */
function gatedGateway() {
  const gate = deferred();
  const api = boardGateway();
  const succeed = api.routes[PATCH(brief)]!;
  api.routes[PATCH(brief)] = () => {
    api.routes[PATCH(brief)] = succeed;
    return gate.promise;
  };
  return { api, gate };
}

const sent = (api: ReturnType<typeof boardGateway>) =>
  api.callsTo(PATCH(brief)).map((call) => call.body);

describe("lost saves", () => {
  it("brings a failed edit back once, never over a newer save", async () => {
    const { api, gate } = gatedGateway();
    const user = await open();
    await user.clear(description());
    await user.type(description(), "Old words.");
    await close(user);
    gate.resolve(serverError());
    await screen.findByRole("alert");

    await user.click(opener(brief.title));
    expect(description()).toHaveValue("Old words.");
    await user.clear(description());
    await user.type(description(), "New words.");
    await user.tab();
    await waitFor(() => expect(sent(api)).toHaveLength(2));
    await close(user);

    await user.click(opener(brief.title));
    expect(description()).toHaveValue("New words.");
    await close(user);
    await settle();
    expect(sent(api)).toEqual([{ description: "Old words." }, { description: "New words." }]);
  });

  it("forgets a failed value that a queued newer one replaces", async () => {
    const { api, gate } = gatedGateway();
    const user = await open();
    await user.clear(description());
    await user.type(description(), "x");
    await user.tab();
    await user.clear(description());
    await user.type(description(), "y");
    await close(user);

    gate.resolve(serverError());
    await waitFor(() => expect(sent(api)).toHaveLength(2));
    await settle();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(opener(brief.title));
    expect(description()).toHaveValue("y");
  });

  it("reports a status change that fails after the sheet closed", async () => {
    const { gate } = gatedGateway();
    const user = await open();
    await user.selectOptions(status(), "DONE");
    await close(user);
    gate.resolve(serverError());

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't change the status/i);
    expect(titleIn("todo", brief.title)).toBeInTheDocument();
  });
});

describe("failures beside each other", () => {
  it("keeps a title failure when the status saves, and can try again", async () => {
    const { api, gate } = gatedGateway();
    const user = await open();
    await user.type(title(), " v2");
    await user.tab();
    gate.resolve(serverError());
    await screen.findByRole("alert");

    await user.selectOptions(status(), "DONE");
    await waitFor(() => expect(titleIn("done", brief.title)).toBeInTheDocument());
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't save the title/i);
    expect(within(dialog()).queryByText("Saved")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(sent(api).at(-1)).toEqual({ title: `${brief.title} v2` });
  });

  it("says nothing about a status failure that a newer change overtook", async () => {
    const { api, gate } = gatedGateway();
    const user = await open();
    await user.selectOptions(status(), "IN_PROGRESS");
    await user.selectOptions(status(), "DONE");
    gate.resolve(serverError());

    await waitFor(() => expect(sent(api)).toHaveLength(2));
    await settle();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(status()).toHaveValue("DONE");
  });

  it("announces a move", async () => {
    boardGateway();
    renderBoard();
    await loaded();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: `Move ${brief.title}` }));
    await user.click(screen.getByRole("menuitem", { name: /done/i }));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(`Moved ${brief.title} to Done`),
    );
  });
});
