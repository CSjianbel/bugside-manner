/**
 * Public surface under test: `components/teams/create-team-form.tsx`
 *
 *   export function CreateTeamForm(props: {
 *     onCreated: (team: ApiTeamResponse) => void;
 *   }): JSX    // client component
 *
 * An inline form (not a dialog): a text input labelled "Team name" and a
 * submit button whose name matches /create team/i (or "Creating team..." while
 * pending). It validates the name on the client (trimmed, 1 to 100 characters,
 * `CreateTeamBody`), posts `{ name }` to `POST /api/teams` with `apiFetch` and
 * calls `onCreated` with the 201 `ApiTeamResponse`. On success the input is
 * cleared. Errors:
 *  - empty name: no request; the input is `aria-invalid` and described by the message
 *  - API `details.fieldErrors.name`: shown on the input the same way
 *  - any other failure (500, network, unreadable): a `role="alert"` with a safe
 *    message; the typed name is kept and the user can submit again
 * While pending the button has `aria-disabled="true"` (not `disabled`) and a
 * second submit is ignored. Same conventions as the register form.
 */
import { CreateTeamBody } from "@task-manager/shared/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CreateTeamForm } from "@/components/teams/create-team-form";
import { apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { team } from "./helpers/teams";

const ROUTE = "POST /api/teams";
const NEW_ID = "11111111-2222-4333-8444-555555555555";
const created = () => json(201, team(NEW_ID, "Launch crew"));

const nameInput = () => screen.getByRole("textbox", { name: /team name/i });
const submitButton = () => screen.getByRole("button", { name: /creat(e|ing).*team/i });

async function submitName(name: string) {
  const user = userEvent.setup();
  if (name) await user.type(nameInput(), name);
  await user.click(submitButton());
  return user;
}

describe("CreateTeamForm", () => {
  it("has a labelled name input and an enabled create button", () => {
    render(<CreateTeamForm onCreated={vi.fn()} />);

    expect(nameInput()).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("posts the name with the session cookie, reports the new team and clears the field", async () => {
    const gateway = fakeGateway({ [ROUTE]: created });
    const onCreated = vi.fn();
    render(<CreateTeamForm onCreated={onCreated} />);

    await submitName("Launch crew");

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreated).toHaveBeenCalledWith(team(NEW_ID, "Launch crew"));
    const [call] = gateway.callsTo(ROUTE);
    expect(call!.credentials).toBe("include");
    expect(CreateTeamBody.parse(call!.body)).toEqual({ name: "Launch crew" });
    await waitFor(() => expect(nameInput()).toHaveValue(""));
    expect(nameInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("submits with the Enter key", async () => {
    const gateway = fakeGateway({ [ROUTE]: created });
    render(<CreateTeamForm onCreated={vi.fn()} />);

    await userEvent.setup().type(nameInput(), "Launch crew{Enter}");

    await waitFor(() => expect(gateway.callsTo(ROUTE)).toHaveLength(1));
  });

  it.each([
    ["empty", ""],
    ["only spaces", "    "],
  ])("rejects a name that is %s without calling the API", async (_label, typed) => {
    const gateway = fakeGateway({ [ROUTE]: created });
    const onCreated = vi.fn();
    render(<CreateTeamForm onCreated={onCreated} />);

    await submitName(typed);

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(nameInput()).toHaveAccessibleDescription(/\S/);
    expect(gateway.calls).toHaveLength(0);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("clears the validation error once the user types a name", async () => {
    fakeGateway({ [ROUTE]: created });
    render(<CreateTeamForm onCreated={vi.fn()} />);
    const user = await submitName("");
    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));

    await user.type(nameInput(), "Launch crew");
    await user.click(submitButton());

    await waitFor(() => expect(nameInput()).not.toHaveAttribute("aria-invalid", "true"));
  });

  it("rejects a name longer than 100 characters without calling the API", async () => {
    const gateway = fakeGateway({ [ROUTE]: created });
    render(<CreateTeamForm onCreated={vi.fn()} />);
    const user = userEvent.setup();

    await user.click(nameInput());
    await user.paste("x".repeat(101));
    await user.click(submitButton());

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(gateway.calls).toHaveLength(0);
  });

  it("shows an API field error on the name input and keeps what was typed", async () => {
    fakeGateway({
      [ROUTE]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", { name: ["Enter a team name"] }),
    });
    const onCreated = vi.fn();
    render(<CreateTeamForm onCreated={onCreated} />);

    await submitName("Launch crew");

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(nameInput()).toHaveAccessibleDescription(/enter a team name/i);
    expect(nameInput()).toHaveValue("Launch crew");
    expect(onCreated).not.toHaveBeenCalled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it("blocks the button while pending, keeps focus on it and does not submit twice", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ [ROUTE]: () => pending.promise });
    const onCreated = vi.fn();
    render(<CreateTeamForm onCreated={onCreated} />);
    const user = userEvent.setup();
    await user.type(nameInput(), "Launch crew");
    const button = submitButton();

    await user.click(button);

    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).toHaveFocus();
    await user.click(button);
    await user.type(nameInput(), "{Enter}");
    expect(gateway.callsTo(ROUTE)).toHaveLength(1);
    expect(onCreated).not.toHaveBeenCalled();

    pending.resolve(created());
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
    ["a non-JSON error page", () => new Response("<html>502</html>", { status: 502 })],
  ])("shows a readable message on %s and lets the user try again", async (_label, respond) => {
    const gateway = fakeGateway({ [ROUTE]: respond });
    const onCreated = vi.fn();
    render(<CreateTeamForm onCreated={onCreated} />);

    const user = await submitName("Launch crew");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBeTruthy();
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError|<html|unexpected token/i);
    expect(nameInput()).toHaveValue("Launch crew");
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    expect(onCreated).not.toHaveBeenCalled();

    gateway.routes[ROUTE] = created;
    await user.click(submitButton());
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
