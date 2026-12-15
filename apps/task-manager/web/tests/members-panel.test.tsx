/**
 * Public surface under test: `components/teams/members-panel.tsx`
 *
 *   export function MembersPanel(props: { teamId: string }): JSX    // client component
 *
 * DECISION: members live on their own route, `/teams/<teamId>/members`
 * (`app/teams/[teamId]/members/page.tsx` renders `<MembersPanel teamId>`
 * inside `AppShell`). The team board (slice 3) links to it.
 *
 * DECISION: "owner" is read from the member list, not the teams list: the
 * caller is the entry whose `userId` equals `useMe().id`, and they may add
 * members only if that entry's `role` is "OWNER". The panel therefore makes
 * exactly one request, `GET /api/teams/<teamId>/members`. If the caller is not
 * in the list at all, no add form is shown. It reads `useMe()` (provide it
 * with `MeContext.Provider`).
 *
 * It shows:
 *  - a heading matching /members/i
 *  - loading: `role="status"` (or progressbar, or "Loading" text)
 *  - the members as `listitem`s in API order (joinedAt ascending). Each has the
 *    name, the email, the role as text ("Owner" / "Member") and an avatar made
 *    of initials ("Ada Fixture" -> "AF")
 *  - owner only: an `AddMemberForm` (components/teams/add-member-form.tsx);
 *    a member added through it is appended to the END of the list without a
 *    second GET. Non-owners see no email input and no add button.
 *  - 404 NOT_FOUND on the list: a clear message that the team was not found or
 *    the user is not a member (text matching /not found/i and /not a member/i),
 *    a link named /teams/i to `/teams`, no retry, no add form
 *  - any other failure: `role="alert"` with a safe message and "Try again"
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/shell/app-shell";
import { MeContext } from "@/components/shell/me-context";
import { MembersPanel } from "@/components/teams/members-panel";
import { ada, apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { destination, visit } from "./helpers/navigation";
import { bo, cy, member, memberList, TEAM_ID } from "./helpers/teams";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const LIST = `GET /api/teams/${TEAM_ID}/members`;
const ADD = `POST /api/teams/${TEAM_ID}/members`;

const ownerAda = member(ada, "OWNER", "2026-12-10T08:00:00.000Z");
const memberBo = member(bo, "MEMBER", "2026-12-11T08:00:00.000Z");
const memberCy = member(cy, "MEMBER", "2026-12-14T10:00:00.000Z");

const asOwner = () => json(200, memberList(ownerAda, memberBo));
const asMember = () => json(200, memberList(ownerAda, memberBo));

const renderPanel = (me = ada) =>
  render(
    <MeContext.Provider value={me}>
      <MembersPanel teamId={TEAM_ID} />
    </MeContext.Provider>,
  );

const emailInput = () => screen.getByLabelText(/email/i, { selector: "input" });
const addButton = () => screen.getByRole("button", { name: /add(ing)? member/i });
const rows = () => screen.getAllByRole("listitem");

beforeEach(() => visit(`/teams/${TEAM_ID}/members`));

describe("MembersPanel list", () => {
  it("shows a loading state first, then the members", async () => {
    const pending = deferred();
    fakeGateway({ [LIST]: () => pending.promise });
    renderPanel();

    expect(
      screen.queryByRole("status") ??
        screen.queryByRole("progressbar") ??
        screen.getByText(/loading/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(bo.email)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i, { selector: "input" })).not.toBeInTheDocument();

    pending.resolve(asOwner());
    expect(await screen.findByText(bo.email)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /members/i })).toBeInTheDocument();
  });

  it("loads the team's members once, with the session cookie", async () => {
    const gateway = fakeGateway({ [LIST]: asOwner });
    renderPanel();

    await screen.findByText(bo.email);

    expect(gateway.calls).toHaveLength(1);
    expect(gateway.callsTo(LIST)[0]!.credentials).toBe("include");
  });

  it("shows each member's avatar initials, name, email and role in API order", async () => {
    fakeGateway({ [LIST]: asOwner });
    renderPanel();

    await screen.findByText(bo.email);

    const [first, second] = rows();
    expect(within(first!).getByText("AF")).toBeInTheDocument();
    expect(within(first!).getByText(ada.name)).toBeInTheDocument();
    expect(within(first!).getByText(ada.email)).toBeInTheDocument();
    expect(within(first!).getByText(/owner/i)).toBeInTheDocument();
    expect(within(second!).getByText("BS")).toBeInTheDocument();
    expect(within(second!).getByText(bo.name)).toBeInTheDocument();
    expect(within(second!).getByText(bo.email)).toBeInTheDocument();
    expect(within(second!).getByText(/^member$/i)).toBeInTheDocument();
    expect(within(second!).queryByText(/owner/i)).not.toBeInTheDocument();
  });

  it("shows names as plain text, never as markup", async () => {
    const odd = { ...bo, name: "<i>Bo</i> & Co" };
    fakeGateway({ [LIST]: () => json(200, memberList(ownerAda, member(odd, "MEMBER"))) });
    renderPanel();

    expect(await screen.findByText("<i>Bo</i> & Co")).toBeInTheDocument();
  });
});

describe("MembersPanel owner and non-owner", () => {
  it("offers the add form to the owner", async () => {
    fakeGateway({ [LIST]: asOwner });
    renderPanel(ada);

    await screen.findByText(bo.email);

    expect(emailInput()).toBeInTheDocument();
    expect(addButton()).toBeInTheDocument();
  });

  it("hides the add form from a plain member", async () => {
    fakeGateway({ [LIST]: asMember });
    renderPanel({ ...bo, createdAt: ada.createdAt });

    await screen.findByText(ada.email);

    expect(screen.queryByLabelText(/email/i, { selector: "input" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add/i })).not.toBeInTheDocument();
    expect(rows()).toHaveLength(2);
  });

  it("hides the add form when the caller is not in the list", async () => {
    fakeGateway({ [LIST]: asOwner });
    renderPanel({ ...cy, createdAt: ada.createdAt });

    await screen.findByText(bo.email);

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add/i })).not.toBeInTheDocument();
  });

  it("appends a new member to the end of the list and clears the field, without reloading", async () => {
    const gateway = fakeGateway({ [LIST]: asOwner, [ADD]: () => json(201, memberCy) });
    renderPanel();
    const user = userEvent.setup();
    await screen.findByText(bo.email);

    await user.type(emailInput(), cy.email);
    await user.click(addButton());

    await waitFor(() => expect(rows()).toHaveLength(3));
    const last = rows()[2]!;
    expect(within(last).getByText(cy.name)).toBeInTheDocument();
    expect(within(last).getByText(cy.email)).toBeInTheDocument();
    expect(within(last).getByText("CP")).toBeInTheDocument();
    expect(within(last).getByText(/^member$/i)).toBeInTheDocument();
    expect(emailInput()).toHaveValue("");
    expect(gateway.callsTo(LIST)).toHaveLength(1);
    expect(gateway.callsTo(ADD)).toHaveLength(1);
    expect(gateway.callsTo(ADD)[0]!.body).toEqual({ email: cy.email });
  });

  it("shows a 409 'already a member' on the email field and keeps the list as it was", async () => {
    const message = "This person is already a member";
    fakeGateway({
      [LIST]: asOwner,
      [ADD]: () => apiError(409, "CONFLICT", message, { email: [message] }),
    });
    renderPanel();
    const user = userEvent.setup();
    await screen.findByText(bo.email);

    await user.type(emailInput(), bo.email);
    await user.click(addButton());

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(/already a member/i);
    expect(rows()).toHaveLength(2);
  });

  it("shows a 404 'no such user' on the email field", async () => {
    const message = "No user with this email";
    fakeGateway({
      [LIST]: asOwner,
      [ADD]: () => apiError(404, "NOT_FOUND", message, { email: [message] }),
    });
    renderPanel();
    const user = userEvent.setup();
    await screen.findByText(bo.email);

    await user.type(emailInput(), "nobody@example.test");
    await user.click(addButton());

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(/no user/i);
    // Adding failed; the members list itself is still fine, so no page-level not-found state.
    expect(screen.queryByText(/not a member/i)).not.toBeInTheDocument();
    expect(screen.getByText(bo.email)).toBeInTheDocument();
  });

  it("shows 403 FORBIDDEN as a form-level message and keeps the list", async () => {
    fakeGateway({
      [LIST]: asOwner,
      [ADD]: () => apiError(403, "FORBIDDEN", "Only the team owner can add members"),
    });
    renderPanel();
    const user = userEvent.setup();
    await screen.findByText(bo.email);

    await user.type(emailInput(), cy.email);
    await user.click(addButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/owner/i);
    expect(emailInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(rows()).toHaveLength(2);
  });
});

describe("MembersPanel failures", () => {
  it("explains a 404 as 'team not found or not a member' and links back to teams", async () => {
    const gateway = fakeGateway({ [LIST]: () => apiError(404, "NOT_FOUND", "Team not found") });
    renderPanel();

    expect(await screen.findByText(/not found/i)).toBeInTheDocument();
    expect(screen.getByText(/not a member/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /teams/i })).toHaveAttribute("href", "/teams");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again|retry/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    expect(gateway.calls).toHaveLength(1);
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
    ["an upstream error", () => apiError(502, "UPSTREAM_ERROR", "Users service is down")],
  ])("shows an error with a retry after %s, not the not-found message", async (_l, respond) => {
    const gateway = fakeGateway({ [LIST]: respond });
    renderPanel();

    const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError/i);
    expect(screen.queryByText(/not a member/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    gateway.routes[LIST] = asOwner;
    await userEvent.setup().click(screen.getByRole("button", { name: /try again|retry/i }));

    expect(await screen.findByText(bo.email)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends the user to login with a return path when the list answers 401", async () => {
    visit(`/teams/${TEAM_ID}/members`);
    fakeGateway({
      "GET /api/me": () => json(200, ada),
      [LIST]: () => apiError(401, "UNAUTHENTICATED", "Sign in to continue"),
    });
    render(
      <AppShell>
        <MembersPanel teamId={TEAM_ID} />
      </AppShell>,
    );

    await waitFor(() => expect(destination().pathname).toBe("/login"));
    expect(destination().searchParams.get("next")).toBe(`/teams/${TEAM_ID}/members`);
  });
});
