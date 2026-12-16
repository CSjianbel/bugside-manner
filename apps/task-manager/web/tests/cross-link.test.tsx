/**
 * The link between login and register carries a safe `next` across, and a
 * pending submit ignores Enter and clicks.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { ada, deferred, fakeGateway, json } from "./helpers/api";
import { navigations, visit } from "./helpers/navigation";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const NEXT = "/teams/abc123?mine=true";
const registerLink = () => screen.getByRole("link", { name: /create|register|sign up/i });

describe("auth cross-links", () => {
  beforeEach(() => visit("/login"));

  it("login links to register with next", () => {
    visit(`/login?next=${encodeURIComponent(NEXT)}`);
    render(<LoginForm />);
    expect(registerLink().getAttribute("href")).toBe(`/register?next=${encodeURIComponent(NEXT)}`);
  });

  it("register links to login with next", () => {
    visit(`/register?next=${encodeURIComponent(NEXT)}`);
    render(<RegisterForm />);
    const link = screen.getByRole("link", { name: /log ?in/i });
    expect(link.getAttribute("href")).toBe(`/login?next=${encodeURIComponent(NEXT)}`);
  });

  it("links without next when there is none", () => {
    render(<LoginForm />);
    expect(registerLink()).toHaveAttribute("href", "/register");
  });

  it.each(["//evil.test", "https://evil.test", "/login"])(
    "does not carry the unsafe next=%s",
    (next) => {
      visit(`/login?next=${encodeURIComponent(next)}`);
      render(<LoginForm />);
      const href = registerLink().getAttribute("href");
      expect(href).not.toContain("evil");
      expect(href).not.toContain("%2Flogin");
    },
  );

  it("register returns to next after signing up", async () => {
    visit(`/register?next=${encodeURIComponent(NEXT)}`);
    fakeGateway({ "POST /api/auth/register": () => json(201, { user: ada }) });
    render(<RegisterForm />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/name/i), ada.name);
    await user.type(screen.getByLabelText(/email/i), ada.email);
    await user.type(screen.getByLabelText(/password/i), "correct horse battery");
    await user.click(screen.getByRole("button", { name: /create account/i }));
    await waitFor(() => expect(navigations()).toEqual([NEXT]));
  });

  it("a pending register sends one request on repeated Enter and clicks", async () => {
    const pending = deferred();
    const gateway = fakeGateway({ "POST /api/auth/register": () => pending.promise });
    render(<RegisterForm />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/name/i), ada.name);
    await user.type(screen.getByLabelText(/email/i), ada.email);
    await user.type(screen.getByLabelText(/password/i), "correct horse battery{Enter}");
    await user.keyboard("{Enter}{Enter}");
    await user.click(screen.getByRole("button", { name: /creating account/i }));
    expect(gateway.callsTo("POST /api/auth/register")).toHaveLength(1);
    pending.resolve(json(201, { user: ada }));
    await waitFor(() => expect(navigations()).toEqual(["/teams"]));
  });
});
