/**
 * Public surface under test: `components/teams/add-member-form.tsx`
 *
 *   export function AddMemberForm(props: {
 *     teamId: string;
 *     onAdded: (member: ApiTeamMemberResponse) => void;
 *   }): JSX    // client component
 *
 * An inline form: a text input labelled "Email" (type="email") and a submit
 * button whose name matches /add member/i (or "Adding member..." while
 * pending). It does not decide who may see it; `MembersPanel` does.
 * It validates the email on the client (`AddMemberBody`), posts `{ email }` to
 * `POST /api/teams/<teamId>/members` with `apiFetch` and calls `onAdded` with
 * the 201 `ApiTeamMemberResponse`. On success the input is cleared.
 * Errors:
 *  - empty or malformed email: no request; input `aria-invalid` and described
 *  - 404 NOT_FOUND, 409 CONFLICT or 400 with `details.fieldErrors.email`: shown
 *    on the email input (`aria-invalid`, accessible description); the typed
 *    email is kept so it can be fixed
 *  - 403 FORBIDDEN: a form-level `role="alert"`, input not marked invalid
 *  - 404 without field errors (team vanished), 500, network, unreadable: a
 *    form-level `role="alert"` with a safe message
 * Pending: button `aria-disabled="true"` (not `disabled`), focus stays, a
 * second submit is ignored.
 */
import { AddMemberBody } from "@task-manager/shared/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddMemberForm } from "@/components/teams/add-member-form";
import { apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { bo, member, TEAM_ID } from "./helpers/teams";

const ROUTE = `POST /api/teams/${TEAM_ID}/members`;
const added = () => json(201, member(bo, "MEMBER", "2026-12-14T10:00:00.000Z"));

const emailInput = () => screen.getByLabelText(/email/i, { selector: "input" });
const submitButton = () => screen.getByRole("button", { name: /add(ing)? member/i });

function setup(onAdded = vi.fn()) {
  render(<AddMemberForm teamId={TEAM_ID} onAdded={onAdded} />);
  return { onAdded, user: userEvent.setup() };
}

describe("AddMemberForm", () => {
  it("has a labelled email input and an enabled button", () => {
    setup();

    expect(emailInput()).toHaveAttribute("type", "email");
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("posts the email, reports the new member and clears the field", async () => {
    const gateway = fakeGateway({ [ROUTE]: added });
    const { onAdded, user } = setup();

    await user.type(emailInput(), bo.email);
    await user.click(submitButton());

    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(onAdded).toHaveBeenCalledWith(member(bo, "MEMBER", "2026-12-14T10:00:00.000Z"));
    const [call] = gateway.callsTo(ROUTE);
    expect(call!.credentials).toBe("include");
    expect(AddMemberBody.parse(call!.body)).toEqual({ email: bo.email });
    await waitFor(() => expect(emailInput()).toHaveValue(""));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(emailInput()).not.toHaveAttribute("aria-invalid", "true");
  });

  it.each([
    ["empty", ""],
    ["not an email", "not-an-email"],
  ])("rejects an email that is %s without calling the API", async (_label, typed) => {
    const gateway = fakeGateway({ [ROUTE]: added });
    const { onAdded, user } = setup();

    if (typed) await user.type(emailInput(), typed);
    await user.click(submitButton());

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(/\S/);
    expect(gateway.calls).toHaveLength(0);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it.each([
    [404, "NOT_FOUND", "No user with this email"],
    [409, "CONFLICT", "This person is already a member"],
    [400, "VALIDATION_FAILED", "Enter a valid email address"],
  ])("shows a %i %s on the email field and lets the user fix it", async (status, code, message) => {
    const gateway = fakeGateway({
      [ROUTE]: () => apiError(status, code, message, { email: [message] }),
    });
    const { onAdded, user } = setup();

    await user.type(emailInput(), bo.email);
    await user.click(submitButton());

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(new RegExp(message, "i"));
    expect(emailInput()).toHaveValue(bo.email);
    expect(onAdded).not.toHaveBeenCalled();
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");

    gateway.routes[ROUTE] = added;
    await user.clear(emailInput());
    await user.type(emailInput(), "cy@example.test");
    await user.click(submitButton());
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(emailInput()).not.toHaveAttribute("aria-invalid", "true");
  });

  it("shows 403 FORBIDDEN as a form-level message, not on the field", async () => {
    fakeGateway({
      [ROUTE]: () => apiError(403, "FORBIDDEN", "Only the team owner can add members"),
    });
    const { onAdded, user } = setup();

    await user.type(emailInput(), bo.email);
    await user.click(submitButton());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/owner/i);
    expect(emailInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(emailInput()).toHaveValue(bo.email);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("blocks the button while pending, keeps focus on it and does not submit twice", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ [ROUTE]: () => pending.promise });
    const { onAdded, user } = setup();
    await user.type(emailInput(), bo.email);
    const button = submitButton();

    await user.click(button);

    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).toHaveFocus();
    await user.click(button);
    await user.type(emailInput(), "{Enter}");
    expect(gateway.callsTo(ROUTE)).toHaveLength(1);

    pending.resolve(added());
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
    ["an unknown team", () => apiError(404, "NOT_FOUND", "Team not found")],
    ["a non-JSON error page", () => new Response("<html>502</html>", { status: 502 })],
  ])("shows a form-level alert on %s and lets the user retry", async (_label, respond) => {
    const gateway = fakeGateway({ [ROUTE]: respond });
    const { onAdded, user } = setup();

    await user.type(emailInput(), bo.email);
    await user.click(submitButton());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBeTruthy();
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError|<html|unexpected token/i);
    expect(emailInput()).toHaveValue(bo.email);
    expect(emailInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(submitButton()).not.toHaveAttribute("aria-disabled");

    gateway.routes[ROUTE] = added;
    await user.click(submitButton());
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
