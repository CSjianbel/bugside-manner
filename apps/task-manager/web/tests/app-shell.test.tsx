/**
 * Public surface under test: `components/shell/app-shell.tsx`
 *
 *   export function AppShell({ children }: { children: ReactNode }): JSX   // client component
 *
 * It loads `GET /api/me`, renders `children` only once the user is known, and
 * has a user menu (a button whose accessible name includes the user's name)
 * with a "Log out" item. While mounted, a 401 from any session request made
 * with `apiFetch` sends the user to `/login?next=<current path and query>`.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/shell/app-shell";
import { apiFetch } from "@/lib/api/client";
import {
  ada,
  apiError,
  deferred,
  fakeGateway,
  json,
  networkFailure,
  noContent,
} from "./helpers/api";
import { destination, navigations, visit } from "./helpers/navigation";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const me = () => json(200, ada);
const expired = () => apiError(401, "UNAUTHENTICATED", "Sign in to continue");

/** A page inside the shell that calls a session route on demand. */
function Page() {
  return (
    <>
      <h1>Protected page</h1>
      <button type="button" onClick={() => void apiFetch("/api/teams").catch(() => {})}>
        Load teams
      </button>
    </>
  );
}

const renderShell = () =>
  render(
    <AppShell>
      <Page />
    </AppShell>,
  );

const menuButton = () => screen.findByRole("button", { name: /ada fixture/i });

async function logOut() {
  const user = userEvent.setup();
  await user.click(await menuButton());
  const name = /log ?out|sign ?out/i;
  const item = await waitFor(
    () => screen.queryByRole("menuitem", { name }) ?? screen.getByRole("button", { name }),
  );
  await user.click(item);
}

beforeEach(() => visit("/teams"));

describe("AppShell loading the user", () => {
  it("shows a loading state and no page content until the user is known", async () => {
    const pending = deferred();
    fakeGateway({ "GET /api/me": () => pending.promise });
    renderShell();

    expect(
      screen.queryByRole("status") ??
        screen.queryByRole("progressbar") ??
        screen.getByText(/loading/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Protected page" })).not.toBeInTheDocument();

    pending.resolve(me());
    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    expect(await menuButton()).toBeInTheDocument();
  });

  it("loads /api/me with the session cookie", async () => {
    const gateway = fakeGateway({ "GET /api/me": me });
    renderShell();

    await menuButton();

    expect(gateway.callsTo("GET /api/me")[0]!.credentials).toBe("include");
    expect(navigations()).toHaveLength(0);
  });

  it("sends a signed-out visitor to login with a return path", async () => {
    visit("/teams/abc123?mine=true");
    fakeGateway({ "GET /api/me": expired });
    renderShell();

    await waitFor(() => expect(destination().pathname).toBe("/login"));
    expect(destination().searchParams.get("next")).toBe("/teams/abc123?mine=true");
    expect(screen.queryByRole("heading", { name: "Protected page" })).not.toBeInTheDocument();
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
  ])("shows an error with a retry after %s", async (_label, respond) => {
    const gateway = fakeGateway({ "GET /api/me": respond });
    renderShell();

    const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError/i);
    expect(navigations()).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: "Protected page" })).not.toBeInTheDocument();

    gateway.routes["GET /api/me"] = me;
    await userEvent.setup().click(screen.getByRole("button", { name: /try again|retry/i }));

    expect(await screen.findByRole("heading", { name: "Protected page" })).toBeInTheDocument();
    expect(await menuButton()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AppShell session expiry", () => {
  it("sends the user to login when a later session request answers 401", async () => {
    visit("/teams/abc123");
    fakeGateway({ "GET /api/me": me, "GET /api/teams": expired });
    renderShell();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Load teams" }));

    await waitFor(() => expect(destination().pathname).toBe("/login"));
    expect(destination().searchParams.get("next")).toBe("/teams/abc123");
  });

  it.each([
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [500, "INTERNAL"],
  ])("stays put on %i %s", async (status, code) => {
    const gateway = fakeGateway({
      "GET /api/me": me,
      "GET /api/teams": () => apiError(status, code, "Nope"),
    });
    renderShell();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Load teams" }));

    await waitFor(() => expect(gateway.callsTo("GET /api/teams")).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(navigations()).toHaveLength(0);
  });
});

describe("AppShell log out", () => {
  it("posts to logout and goes to /login", async () => {
    const gateway = fakeGateway({ "GET /api/me": me, "POST /api/auth/logout": noContent });
    renderShell();

    await logOut();

    await waitFor(() => expect(navigations()).toContain("/login"));
    expect(navigations().every((href) => href === "/login")).toBe(true);
    expect(gateway.callsTo("POST /api/auth/logout")).toHaveLength(1);
    expect(gateway.callsTo("POST /api/auth/logout")[0]!.credentials).toBe("include");
  });

  it.each([
    ["a server error", () => apiError(500, "INTERNAL", "Something went wrong")],
    ["a network failure", networkFailure],
  ])("shows an error and stays signed in after %s", async (_label, respond) => {
    fakeGateway({ "GET /api/me": me, "POST /api/auth/logout": respond });
    renderShell();

    await logOut();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent?.trim()).toBeTruthy();
    expect(alert).not.toHaveTextContent(/failed to fetch|TypeError/i);
    expect(navigations()).toHaveLength(0);
    expect(
      screen.getByRole("heading", { name: "Protected page", hidden: true }),
    ).toBeInTheDocument();
  });
});
