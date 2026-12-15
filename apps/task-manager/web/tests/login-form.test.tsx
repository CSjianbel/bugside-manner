/**
 * Public surface under test: `components/auth/login-form.tsx`
 *
 *   export function LoginForm(): JSX    // client component, no props
 *
 * It reads `?next=` with `useSearchParams` and navigates with `useRouter`.
 */
import { LoginBody } from "@task-manager/shared/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { ada, apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { destination, navigations, visit } from "./helpers/navigation";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const ROUTE = "POST /api/auth/login";
const ok = () => json(200, { user: ada });
const wrongPassword = () => apiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");

const emailInput = () => screen.getByLabelText(/email/i, { selector: "input" });
const passwordInput = () => screen.getByLabelText(/password/i, { selector: "input" });
const submitButton = () => screen.getByRole("button", { name: /^(log|sign)(ging|ing)? ?in/i });

async function submit(password = "correct horse battery") {
  const user = userEvent.setup();
  await user.type(emailInput(), ada.email);
  await user.type(passwordInput(), password);
  await user.click(submitButton());
  return user;
}

beforeEach(() => visit("/login"));

describe("LoginForm", () => {
  it("has labelled email and password inputs and a link to register", () => {
    render(<LoginForm />);

    expect(emailInput()).toHaveAttribute("type", "email");
    expect(passwordInput()).toHaveAttribute("type", "password");
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    const link = screen.getByRole("link", { name: /sign up|register|create/i });
    expect(link.getAttribute("href")).toMatch(/^\/register/);
  });

  it("posts the credentials and goes to the teams screen", async () => {
    const gateway = fakeGateway({ [ROUTE]: ok });
    render(<LoginForm />);

    await submit("  spaced password  ");

    await waitFor(() => expect(destination().pathname).toBe("/teams"));
    const [call] = gateway.callsTo(ROUTE);
    expect(gateway.calls).toHaveLength(1);
    expect(call!.credentials).toBe("include");
    // The password is sent exactly as typed.
    expect(LoginBody.parse(call!.body)).toEqual({
      email: ada.email,
      password: "  spaced password  ",
    });
  });

  it("can be submitted with the Enter key", async () => {
    const gateway = fakeGateway({ [ROUTE]: ok });
    render(<LoginForm />);
    const user = userEvent.setup();

    await user.type(emailInput(), ada.email);
    await user.type(passwordInput(), "correct horse battery{Enter}");

    await waitFor(() => expect(destination().pathname).toBe("/teams"));
    expect(gateway.callsTo(ROUTE)).toHaveLength(1);
  });

  it("goes back to the safe `next` path after login", async () => {
    visit(`/login?next=${encodeURIComponent("/teams/abc123?mine=true")}`);
    fakeGateway({ [ROUTE]: ok });
    render(<LoginForm />);

    await submit();

    await waitFor(() => expect(navigations()).toContain("/teams/abc123?mine=true"));
    expect(destination().search).toBe("?mine=true");
  });

  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"])(
    "ignores the unsafe next=%s",
    async (next) => {
      visit(`/login?next=${encodeURIComponent(next)}`);
      fakeGateway({ [ROUTE]: ok });
      render(<LoginForm />);

      await submit();

      await waitFor(() => expect(navigations()).not.toHaveLength(0));
      expect(navigations()).toEqual(["/teams"]);
    },
  );

  it("blocks the button while pending, keeps focus on it and does not submit twice", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ [ROUTE]: () => pending.promise });
    render(<LoginForm />);
    const user = userEvent.setup();
    await user.type(emailInput(), ada.email);
    await user.type(passwordInput(), "correct horse battery");
    const button = submitButton();

    await user.click(button);

    // aria-disabled, not disabled: a keyboard user's focus must stay on the button.
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    expect(button).toHaveFocus();
    await user.click(button);
    await user.type(passwordInput(), "{Enter}");
    expect(gateway.callsTo(ROUTE)).toHaveLength(1);
    expect(navigations()).toHaveLength(0);

    pending.resolve(ok());
    await waitFor(() => expect(destination().pathname).toBe("/teams"));
  });

  it("shows wrong credentials on the form, not as an expired session", async () => {
    visit("/login?next=%2Fteams%2Fabc123");
    const gateway = fakeGateway({ [ROUTE]: wrongPassword });
    render(<LoginForm />);

    const user = await submit("wrong password");

    expect(await screen.findByRole("alert")).toHaveTextContent(/email or password is incorrect/i);
    expect(navigations()).toHaveLength(0);
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    expect(emailInput()).toHaveValue(ada.email);

    // Trying again with the right password still honours `next`.
    gateway.routes[ROUTE] = ok;
    await user.clear(passwordInput());
    await user.type(passwordInput(), "correct horse battery");
    await user.click(submitButton());
    await waitFor(() => expect(destination().pathname).toBe("/teams/abc123"));
  });

  it("ties server validation errors to their inputs", async () => {
    fakeGateway({
      [ROUTE]: () =>
        apiError(400, "VALIDATION_FAILED", "Check the form", {
          email: ["Enter a valid email address"],
          password: ["Enter your password"],
        }),
    });
    render(<LoginForm />);

    await submit();

    await waitFor(() => expect(emailInput()).toHaveAttribute("aria-invalid", "true"));
    expect(emailInput()).toHaveAccessibleDescription(/enter a valid email address/i);
    expect(passwordInput()).toHaveAttribute("aria-invalid", "true");
    expect(passwordInput()).toHaveAccessibleDescription(/enter your password/i);
    expect(navigations()).toHaveLength(0);
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["the users service being down", () => apiError(502, "UPSTREAM_ERROR", "Service unavailable")],
    ["a network failure", networkFailure],
    ["a non-JSON error page", () => new Response("<html>502</html>", { status: 502 })],
  ])("shows a readable message on %s and lets the user retry", async (_label, respond) => {
    fakeGateway({ [ROUTE]: respond });
    render(<LoginForm />);

    await submit();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBeTruthy();
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError|<html|unexpected token/i);
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).not.toHaveAttribute("aria-disabled");
    expect(navigations()).toHaveLength(0);
  });
});
