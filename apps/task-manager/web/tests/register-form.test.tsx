/**
 * Public surface under test: `components/auth/register-form.tsx`
 *
 *   export function RegisterForm(): JSX    // client component, no props
 *
 * It reads `?next=` with `useSearchParams` and navigates with `useRouter`.
 */
import { RegisterBody } from "@task-manager/shared/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterForm } from "@/components/auth/register-form";
import { ada, apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { destination, navigations, visit } from "./helpers/navigation";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const ROUTE = "POST /api/auth/register";
const created = () => json(201, { user: ada });

const nameInput = () => screen.getByLabelText(/name/i, { selector: "input" });
const emailInput = () => screen.getByLabelText(/email/i, { selector: "input" });
const passwordInput = () => screen.getByLabelText(/password/i, { selector: "input" });
const submitButton = () =>
  screen.getByRole("button", { name: /creat(e|ing).*account|sign(ing)? ?up|register/i });

async function fill() {
  const user = userEvent.setup();
  await user.type(nameInput(), ada.name);
  await user.type(emailInput(), ada.email);
  await user.type(passwordInput(), "correct horse battery");
  return user;
}

async function submit() {
  const user = await fill();
  await user.click(submitButton());
  return user;
}

beforeEach(() => visit("/register"));

describe("RegisterForm", () => {
  it("has labelled name, email and password inputs and a link to log in", () => {
    render(<RegisterForm />);

    expect(nameInput()).toBeInTheDocument();
    expect(emailInput()).toHaveAttribute("type", "email");
    expect(passwordInput()).toHaveAttribute("type", "password");
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    const link = screen.getByRole("link", { name: /log ?in|sign ?in/i });
    expect(link.getAttribute("href")).toMatch(/^\/login/);
  });

  it("posts the new account and goes to the teams screen", async () => {
    const gateway = fakeGateway({ [ROUTE]: created });
    render(<RegisterForm />);

    await submit();

    await waitFor(() => expect(destination().pathname).toBe("/teams"));
    expect(gateway.calls).toHaveLength(1);
    const [call] = gateway.callsTo(ROUTE);
    expect(call!.credentials).toBe("include");
    expect(RegisterBody.parse(call!.body)).toEqual({
      name: ada.name,
      email: ada.email,
      password: "correct horse battery",
    });
  });

  it("honours a safe `next` path", async () => {
    visit("/register?next=%2Fteams%2Fabc123");
    fakeGateway({ [ROUTE]: created });
    render(<RegisterForm />);

    await submit();

    await waitFor(() => expect(destination().pathname).toBe("/teams/abc123"));
  });

  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"])(
    "ignores the unsafe next=%s",
    async (next) => {
      visit(`/register?next=${encodeURIComponent(next)}`);
      fakeGateway({ [ROUTE]: created });
      render(<RegisterForm />);

      await submit();

      await waitFor(() => expect(navigations()).not.toHaveLength(0));
      expect(navigations()).toEqual(["/teams"]);
    },
  );

  it("blocks the button while pending, keeps focus on it and does not submit twice", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ [ROUTE]: () => pending.promise });
    render(<RegisterForm />);
    const user = await fill();
    const button = submitButton();

    await user.click(button);

    // aria-disabled, not disabled: a keyboard user's focus must stay on the button.
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).toHaveFocus();
    await user.click(button);
    await user.type(passwordInput(), "{Enter}");
    expect(gateway.callsTo(ROUTE)).toHaveLength(1);
    expect(navigations()).toHaveLength(0);

    pending.resolve(created());
    await waitFor(() => expect(destination().pathname).toBe("/teams"));
  });

  it("shows 'already registered' (409) on the email field and lets the user fix it", async () => {
    const message = "An account with this email already exists";
    const gateway = fakeGateway({
      [ROUTE]: () => apiError(409, "CONFLICT", message, { email: [message] }),
    });
    render(<RegisterForm />);

    const user = await submit();

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(/already exists/i);
    expect(nameInput()).not.toHaveAttribute("aria-invalid", "true");
    expect(navigations()).toHaveLength(0);
    expect(nameInput()).toHaveValue(ada.name);
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");

    gateway.routes[ROUTE] = created;
    await user.clear(emailInput());
    await user.type(emailInput(), "ada.second@example.test");
    await user.click(submitButton());
    await waitFor(() => expect(destination().pathname).toBe("/teams"));
  });

  it("ties each server validation error to its input", async () => {
    fakeGateway({
      [ROUTE]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", {
          name: ["Enter your name"],
          email: ["Enter a valid email address"],
          password: ["Use at most 72 bytes"],
        }),
    });
    render(<RegisterForm />);

    await submit();

    await waitFor(() => expect(nameInput()).toHaveAttribute("aria-invalid", "true"));
    expect(nameInput()).toHaveAccessibleDescription(/enter your name/i);
    expect(emailInput()).toHaveAttribute("aria-invalid", "true");
    expect(emailInput()).toHaveAccessibleDescription(/valid email/i);
    expect(passwordInput()).toHaveAttribute("aria-invalid", "true");
    expect(passwordInput()).toHaveAccessibleDescription(/72 bytes/i);
    expect(navigations()).toHaveLength(0);
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
    ["a non-JSON error page", () => new Response("<html>502</html>", { status: 502 })],
  ])("shows a readable message on %s and lets the user retry", async (_label, respond) => {
    fakeGateway({ [ROUTE]: respond });
    render(<RegisterForm />);

    await submit();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBeTruthy();
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError|<html|unexpected token/i);
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    expect(navigations()).toHaveLength(0);
  });
});
