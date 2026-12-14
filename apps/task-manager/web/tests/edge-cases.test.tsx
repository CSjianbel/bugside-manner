/**
 * Edge cases for the auth slice: `next` values that would strand the user,
 * odd gateway replies, repeat presses and the account menu from the keyboard.
 */
import { ApiAuthResponse } from "@task-manager/shared/contracts";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { AppShell } from "@/components/shell/app-shell";
import { apiFetch } from "@/lib/api/client";
import { safeNextPath } from "@/lib/session/next-path";
import { ada, apiError, deferred, fakeGateway, json, noContent } from "./helpers/api";
import { navigations, visit } from "./helpers/navigation";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

describe("next pointing back at an auth screen", () => {
  beforeEach(() => visit("/login"));

  it.each([
    "/login",
    "/login?next=%2Fteams",
    "/register",
    "/login/",
    "/teams/../login",
    "/register#top",
  ])("falls back to /teams for %s", (next) => {
    expect(safeNextPath(next)).toBe("/teams");
  });

  it.each(["/login-history", "/registered"])("still keeps the look-alike path %s", (next) => {
    expect(safeNextPath(next)).toBe(next);
  });

  it("leaves the login screen after a successful login", async () => {
    visit("/login?next=%2Flogin");
    fakeGateway({ "POST /api/auth/login": () => json(200, { user: ada }) });
    render(<LoginForm />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), ada.email);
    await user.type(screen.getByLabelText(/password/i), "correct horse battery{Enter}");

    await waitFor(() => expect(navigations()).toEqual(["/teams"]));
  });
});

describe("safeNextPath with encoded and dot-segment tricks", () => {
  it.each([
    "/.//evil.test",
    "/..//evil.test",
    "/%2e//evil.test",
    "/teams/..//evil.test",
    "/\r/evil.test",
    "/\u0000/evil.test",
  ])("rejects %j", (next) => {
    expect(safeNextPath(next)).toBe("/teams");
  });

  it.each(["/%2F%2Fevil.test", "/%5Cevil.test", "/%09/evil.test", "/@evil.test"])(
    "keeps %s on this origin",
    (next) => {
      const result = safeNextPath(next);
      expect(new URL(result, "http://app.invalid").host).toBe("app.invalid");
    },
  );
});

describe("apiFetch with unexpected reply shapes", () => {
  it.each([
    ["an empty body", () => new Response("", { status: 200 })],
    ["HTML", () => new Response("<html></html>", { status: 200 })],
    ["null", () => json(200, null)],
    ["a leaked token", () => json(200, { user: ada, token: "made-up" })],
  ])("rejects %s with a readable ApiError", async (_label, respond) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeGateway({ "GET /api/me": respond });

    await expect(apiFetch("/api/me", { schema: ApiAuthResponse })).rejects.toMatchObject({
      name: "ApiError",
      code: "INTERNAL",
      message: expect.stringMatching(/couldn't read/i),
    });
  });

  it.each([
    ["an unknown error code", { error: { code: "TEAPOT", message: "x", requestId: "r" } }],
    ["no error object", { oops: true }],
  ])("still treats a 401 with %s as signed out", async (_label, body) => {
    fakeGateway({ "GET /api/me": () => json(401, body) });
    await expect(apiFetch("/api/me")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
  });
});

describe("AppShell repeat presses and keyboard menu", () => {
  beforeEach(() => visit("/teams"));

  const renderShell = () =>
    render(
      <AppShell>
        <h1>Protected page</h1>
      </AppShell>,
    );
  const trigger = () => screen.findByRole("button", { name: /ada fixture/i });
  const item = () => screen.getByRole("menuitem");

  it("sends one logout however often the item is pressed", async () => {
    const pending = deferred();
    const gateway = fakeGateway({
      "GET /api/me": () => json(200, ada),
      "POST /api/auth/logout": () => pending.promise,
    });
    renderShell();
    await userEvent.setup().click(await trigger());

    fireEvent.click(item());
    fireEvent.click(item());
    fireEvent.click(item());

    expect(gateway.callsTo("POST /api/auth/logout")).toHaveLength(1);
    pending.resolve(noContent());
    await waitFor(() => expect(navigations()).toEqual(["/login"]));
  });

  it.each(["{Enter}", " ", "{ArrowDown}", "{ArrowUp}"])(
    "opens with %j, focuses the item, and Escape returns to the button",
    async (key) => {
      fakeGateway({ "GET /api/me": () => json(200, ada) });
      renderShell();
      const button = await trigger();
      const user = userEvent.setup();
      button.focus();

      await user.keyboard(key);
      expect(item()).toHaveFocus();

      await user.keyboard("{Escape}");
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute("aria-expanded", "false");
    },
  );

  it("closes on Tab and on an outside press", async () => {
    fakeGateway({ "GET /api/me": () => json(200, ada) });
    renderShell();
    const button = await trigger();
    const user = userEvent.setup();

    await user.click(button);
    await user.tab();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(button);
    await user.click(screen.getByRole("heading", { name: "Protected page" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("keeps Escape working after the menu header is pressed", async () => {
    fakeGateway({ "GET /api/me": () => json(200, ada) });
    renderShell();
    const button = await trigger();
    const user = userEvent.setup();

    await user.click(button);
    await user.click(screen.getByText(ada.email));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it.each([
    ["ArrowDown", "{ArrowDown}"],
    ["ArrowUp", "{ArrowUp}"],
  ])("returns to the item with %s after the header is pressed", async (_label, key) => {
    fakeGateway({ "GET /api/me": () => json(200, ada) });
    renderShell();
    const user = userEvent.setup();

    await user.click(await trigger());
    await user.click(screen.getByText(ada.email));
    await user.keyboard(key);

    expect(item()).toHaveFocus();
  });

  it("redirects once when several requests answer 401", async () => {
    const expired = () => apiError(401, "UNAUTHENTICATED", "Sign in to continue");
    fakeGateway({ "GET /api/me": () => json(200, ada), "GET /api/teams": expired });
    renderShell();
    await trigger();

    await Promise.allSettled([apiFetch("/api/teams"), apiFetch("/api/teams")]);

    expect(navigations()).toEqual(["/login?next=%2Fteams"]);
  });
});
