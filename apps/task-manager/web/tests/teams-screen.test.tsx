/**
 * Public surface under test: `components/teams/teams-screen.tsx`
 *
 *   export function TeamsScreen(): JSX    // client component, no props
 *
 * The content of `app/teams/page.tsx` (rendered inside `AppShell`). It loads
 * `GET /api/teams` with `useResource` and shows:
 *  - a level-1 heading matching /teams/i
 *  - while loading: a `role="status"` (or progressbar, or "Loading" text)
 *  - on failure: a `role="alert"` with a safe message and a "Try again" button
 *  - the teams as a list (`listitem`s) in the order the API sent them (newest
 *    first). Each item has a link named after the team to `/teams/<id>`, and
 *    the caller's role as text ("Owner" or "Member", case-insensitive)
 *  - an inline `CreateTeamForm` (components/teams/create-team-form.tsx) at all
 *    times; a team created through it appears at the TOP of the list without a
 *    second GET /api/teams
 *  - with no teams: an empty state that invites creating the first team (text
 *    matching /first team/i), with the name field and create button visible,
 *    and no list. Creating the team replaces the empty state with the list.
 *
 * `TeamsScreen` does not use `useMe()`, so it needs no provider.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/shell/app-shell";
import { TeamsScreen } from "@/components/teams/teams-screen";
import { ada, apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { destination, navigations, visit } from "./helpers/navigation";
import { team } from "./helpers/teams";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const LIST = "GET /api/teams";
const CREATE = "POST /api/teams";

const ID_A = "aaaaaaaa-1111-4222-8333-444444444444";
const ID_B = "bbbbbbbb-1111-4222-8333-444444444444";
const NEW_ID = "cccccccc-1111-4222-8333-444444444444";

const teams = () => [
  team(ID_A, "Launch crew", "OWNER", "2026-12-12T08:00:00.000Z"),
  team(ID_B, "Support rota", "MEMBER", "2026-12-01T08:00:00.000Z"),
];
const list = (items = teams()) => json(200, { items });

const nameInput = () => screen.getByRole("textbox", { name: /team name/i });
const createButton = () => screen.getByRole("button", { name: /creat(e|ing).*team/i });
const rows = () => screen.getAllByRole("listitem");

beforeEach(() => visit("/teams"));

describe("TeamsScreen list", () => {
  it("shows a loading state first, then the teams", async () => {
    const pending = deferred();
    fakeGateway({ [LIST]: () => pending.promise });
    render(<TeamsScreen />);

    expect(
      screen.queryByRole("status") ??
        screen.queryByRole("progressbar") ??
        screen.getByText(/loading/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /launch crew/i })).not.toBeInTheDocument();

    pending.resolve(list());
    expect(await screen.findByRole("link", { name: /launch crew/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: /teams/i })).toBeInTheDocument();
  });

  it("loads my teams with the session cookie, once", async () => {
    const gateway = fakeGateway({ [LIST]: () => list() });
    render(<TeamsScreen />);

    await screen.findByRole("link", { name: /launch crew/i });

    expect(gateway.callsTo(LIST)).toHaveLength(1);
    expect(gateway.callsTo(LIST)[0]!.credentials).toBe("include");
  });

  it("links each team to its board and shows my role in it", async () => {
    fakeGateway({ [LIST]: () => list() });
    render(<TeamsScreen />);

    const launch = await screen.findByRole("link", { name: /launch crew/i });
    const support = screen.getByRole("link", { name: /support rota/i });

    expect(launch).toHaveAttribute("href", `/teams/${ID_A}`);
    expect(support).toHaveAttribute("href", `/teams/${ID_B}`);
    const [first, second] = rows();
    expect(within(first!).getByText(/owner/i)).toBeInTheDocument();
    expect(within(first!).queryByText(/^member$/i)).not.toBeInTheDocument();
    expect(within(second!).getByText(/^member$/i)).toBeInTheDocument();
    expect(within(second!).queryByText(/owner/i)).not.toBeInTheDocument();
  });

  it("keeps the order the API sent (newest first)", async () => {
    fakeGateway({ [LIST]: () => list() });
    render(<TeamsScreen />);

    await screen.findByRole("link", { name: /launch crew/i });

    const [first, second] = rows();
    expect(within(first!).getByRole("link")).toHaveAccessibleName(/launch crew/i);
    expect(within(second!).getByRole("link")).toHaveAccessibleName(/support rota/i);
  });

  it("shows a team name as plain text, never as markup", async () => {
    const name = "<b>Bold</b> & co";
    fakeGateway({ [LIST]: () => list([team(ID_A, name)]) });
    render(<TeamsScreen />);

    expect(await screen.findByRole("link", { name })).toBeInTheDocument();
  });

  it("always offers the create form, even with teams", async () => {
    fakeGateway({ [LIST]: () => list() });
    render(<TeamsScreen />);

    await screen.findByRole("link", { name: /launch crew/i });

    expect(nameInput()).toBeInTheDocument();
    expect(createButton()).toBeInTheDocument();
  });
});

describe("TeamsScreen empty state", () => {
  it("invites the user to create the first team, with the form in view", async () => {
    fakeGateway({ [LIST]: () => list([]) });
    render(<TeamsScreen />);

    expect(await screen.findByText(/first team/i)).toBeInTheDocument();
    expect(nameInput()).toBeVisible();
    expect(createButton()).toBeVisible();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("replaces the empty state with the list once the first team is created", async () => {
    const gateway = fakeGateway({
      [LIST]: () => list([]),
      [CREATE]: () => json(201, team(NEW_ID, "Launch crew")),
    });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByText(/first team/i);

    await user.type(nameInput(), "Launch crew");
    await user.click(createButton());

    const link = await screen.findByRole("link", { name: /launch crew/i });
    expect(link).toHaveAttribute("href", `/teams/${NEW_ID}`);
    expect(screen.queryByText(/first team/i)).not.toBeInTheDocument();
    expect(gateway.callsTo(LIST)).toHaveLength(1);
  });
});

describe("TeamsScreen failures", () => {
  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
    ["an upstream error", () => apiError(502, "UPSTREAM_ERROR", "Users service is down")],
  ])("shows an error with a retry after %s", async (_label, respond) => {
    const gateway = fakeGateway({ [LIST]: respond });
    render(<TeamsScreen />);

    const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError/i);
    expect(screen.queryByText(/first team/i)).not.toBeInTheDocument();
    expect(navigations()).toHaveLength(0);

    gateway.routes[LIST] = () => list();
    await userEvent.setup().click(screen.getByRole("button", { name: /try again|retry/i }));

    expect(await screen.findByRole("link", { name: /launch crew/i })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("TeamsScreen creating a team", () => {
  it("adds the new team at the top without reloading, and clears the field", async () => {
    const gateway = fakeGateway({
      [LIST]: () => list(),
      [CREATE]: () => json(201, team(NEW_ID, "Night owls")),
    });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /launch crew/i });

    await user.type(nameInput(), "Night owls");
    await user.click(createButton());

    const link = await screen.findByRole("link", { name: /night owls/i });
    expect(link).toHaveAttribute("href", `/teams/${NEW_ID}`);
    const items = rows();
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByRole("link")).toHaveAccessibleName(/night owls/i);
    expect(within(items[0]!).getByText(/owner/i)).toBeInTheDocument();
    expect(nameInput()).toHaveValue("");
    expect(gateway.callsTo(LIST)).toHaveLength(1);
    expect(gateway.callsTo(CREATE)).toHaveLength(1);
    expect(gateway.callsTo(CREATE)[0]!.body).toEqual({ name: "Night owls" });
  });

  it("does not add a team when the name is empty", async () => {
    const gateway = fakeGateway({ [LIST]: () => list() });
    render(<TeamsScreen />);
    await screen.findByRole("link", { name: /launch crew/i });

    await userEvent.setup().click(createButton());

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(gateway.callsTo(CREATE)).toHaveLength(0);
    expect(rows()).toHaveLength(2);
  });

  it("shows API field errors on the name input and leaves the list alone", async () => {
    fakeGateway({
      [LIST]: () => list(),
      [CREATE]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", { name: ["Enter a team name"] }),
    });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /launch crew/i });

    await user.type(nameInput(), "Night owls");
    await user.click(createButton());

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(nameInput()).toHaveAccessibleDescription(/enter a team name/i);
    expect(rows()).toHaveLength(2);
  });

  it("shows a pending state while creating and the list stays usable", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ [LIST]: () => list(), [CREATE]: () => pending.promise });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /launch crew/i });
    await user.type(nameInput(), "Night owls");

    await user.click(createButton());

    await waitFor(() => expect(createButton()).toHaveAttribute("aria-disabled", "true"));
    await user.click(createButton());
    expect(gateway.callsTo(CREATE)).toHaveLength(1);
    expect(rows()).toHaveLength(2);
    expect(screen.getByRole("link", { name: /launch crew/i })).toBeInTheDocument();

    pending.resolve(json(201, team(NEW_ID, "Night owls")));
    expect(await screen.findByRole("link", { name: /night owls/i })).toBeInTheDocument();
  });

  it("keeps the list and shows an alert when creating fails", async () => {
    fakeGateway({
      [LIST]: () => list(),
      [CREATE]: () => apiError(500, "INTERNAL", "Something went wrong"),
    });
    render(<TeamsScreen />);
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /launch crew/i });

    await user.type(nameInput(), "Night owls");
    await user.click(createButton());

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
    expect(nameInput()).toHaveValue("Night owls");
    expect(screen.queryByRole("link", { name: /night owls/i })).not.toBeInTheDocument();
  });
});

describe("TeamsScreen inside AppShell", () => {
  it("sends the user to login with a return path when the list answers 401", async () => {
    fakeGateway({
      "GET /api/me": () => json(200, ada),
      [LIST]: () => apiError(401, "UNAUTHENTICATED", "Sign in to continue"),
    });
    render(
      <AppShell>
        <TeamsScreen />
      </AppShell>,
    );

    await waitFor(() => expect(destination().pathname).toBe("/login"));
    expect(destination().searchParams.get("next")).toBe("/teams");
  });
});
