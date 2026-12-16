/**
 * Slice 5: notifications (team brief, screen 7).
 *
 * Public surface under test:
 *
 *   components/notifications/notification-bell.tsx   // client component
 *     export function NotificationBell(): JSX        // no props
 *
 *   `AppShell` renders it in its header once the user is known.
 *
 * - The bell is a button named "Notifications, N unread" ("Notifications" when
 *   there are none), with `aria-expanded`. It opens a `dialog` named
 *   "Notifications"; Escape closes it and focus returns to the bell.
 * - `GET /api/notifications` (no query: default limit) on load, then every 15 s
 *   only while `document.visibilityState` is "visible"; once more as soon as it
 *   becomes visible again; never two at once. The count is `unreadCount`.
 * - Items are list items, in API order (newest first): "<name> assigned you
 *   <title>", a `<time dateTime={createdAt}>`, and the word "Unread" (may be
 *   visually hidden) on unread ones only. Each holds one button or link.
 * - Opening one closes the panel, calls `useRouter().push` with
 *   `/teams/<teamId>?task=<taskId>` and, if unread, POSTs
 *   `/api/notifications/<id>/read` optimistically. Failure: roll back and show
 *   an `alert`. A list response never turns a locally read item unread again.
 * - A new unread one found by polling is announced in a polite live region.
 * - Poll failures are quiet and keep the last data. 401 goes to login.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { AppShell } from "@/components/shell/app-shell";
import { ada, apiError, deferred, fakeGateway, json, networkFailure } from "./helpers/api";
import { destination, navigations, visit } from "./helpers/navigation";
import {
  bell,
  briefNote,
  inbox,
  itemFor,
  items,
  markedRead,
  notification,
  NOTIFICATIONS,
  oldNote,
  opener,
  panel,
  politely,
  queryPanel,
  READ,
  unread,
  venueNote,
} from "./helpers/notifications";
import { TEAM_ID } from "./helpers/teams";

vi.mock("next/navigation", async () => (await import("./helpers/navigation")).navigationModule);

const all = [venueNote, briefNote, oldNote];
const list = () => inbox(all);
const serverError = () => apiError(500, "INTERNAL", "boom: stack trace");
const expired = () => apiError(401, "UNAUTHENTICATED", "Sign in to continue");

let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  visit("/teams");
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => visibility === "hidden",
  });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "visibilityState");
  Reflect.deleteProperty(document, "hidden");
});

/** Renders the bell and waits for the first list to show in its name. */
async function ready(routes: Parameters<typeof fakeGateway>[0] = {}, count = 2) {
  const gateway = fakeGateway({ [NOTIFICATIONS]: list, ...routes });
  const view = render(<NotificationBell />);
  await waitFor(() => expect(unread()).toBe(count));
  return { gateway, view, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

async function openPanel(user: User) {
  if (bell().getAttribute("aria-expanded") !== "true") await user.click(bell());
  return waitFor(panel);
}

async function openItem(user: User, title: string) {
  await openPanel(user);
  await user.click(await waitFor(() => opener(title)));
}

describe("the bell", () => {
  it("says how many are unread, from one request with no query", async () => {
    const { gateway } = await ready();

    expect(bell()).toHaveAccessibleName(/notifications, 2 unread/i);
    expect(gateway.callsTo(NOTIFICATIONS)).toHaveLength(1);
    expect(gateway.callsTo(NOTIFICATIONS)[0]!.url.search).toBe("");
    expect(gateway.callsTo(NOTIFICATIONS)[0]!.credentials).toBe("include");
  });

  it("uses unreadCount, not the number of items returned", async () => {
    await ready({ [NOTIFICATIONS]: () => inbox([venueNote], 63) }, 63);
  });

  it("mentions no count when nothing is unread", async () => {
    const gateway = fakeGateway({ [NOTIFICATIONS]: () => inbox([oldNote]) });
    render(<NotificationBell />);
    await waitFor(() => expect(gateway.callsTo(NOTIFICATIONS)).toHaveLength(1));
    await openPanel(userEvent.setup());
    await waitFor(() => expect(items()).toHaveLength(1));

    expect(bell()).toHaveAccessibleName(/^notifications$/i);
  });

  it("is rendered in the AppShell header", async () => {
    fakeGateway({ "GET /api/me": () => json(200, ada), [NOTIFICATIONS]: list });
    render(
      <AppShell>
        <p>Page</p>
      </AppShell>,
    );

    await waitFor(() => expect(unread()).toBe(2));
    expect(
      within(screen.getByRole("banner")).getByRole("button", { name: /^notifications/i }),
    ).toBeInTheDocument();
  });
});

describe("the panel", () => {
  it("lists who assigned what, in the API's newest-first order, with a time", async () => {
    const { user } = await ready();
    expect(queryPanel()).not.toBeInTheDocument();

    await openPanel(user);

    expect(bell()).toHaveAttribute("aria-expanded", "true");
    expect(items()).toHaveLength(3);
    expect(items()[0]).toHaveTextContent(/Bo Sample\s*assigned you\s*\W?Book the venue/);
    expect(items()[1]).toHaveTextContent(
      /Cy Placeholder\s*assigned you\s*\W?Draft the launch brief/,
    );
    expect(items()[2]).toHaveTextContent("File the invoices");
    items().forEach((item, i) => {
      const time = item.querySelector("time");
      expect(time).toHaveAttribute("datetime", all[i]!.createdAt);
      expect(time!.textContent?.trim()).toBeTruthy();
    });
  });

  it("marks unread ones in words, not only colour", async () => {
    const { user } = await ready();
    await openPanel(user);

    expect(itemFor("Book the venue")).toHaveTextContent(/unread/i);
    expect(itemFor("Draft the launch brief")).toHaveTextContent(/unread/i);
    expect(itemFor("File the invoices")).not.toHaveTextContent(/unread/i);
  });

  it("closes on Escape and gives focus back to the bell", async () => {
    const { user } = await ready();
    bell().focus();
    await user.keyboard("{Enter}");
    await waitFor(panel);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
    expect(bell()).toHaveFocus();
    expect(bell()).toHaveAttribute("aria-expanded", "false");
  });

  it("opening the panel alone marks nothing read", async () => {
    const { gateway, user } = await ready();
    await openPanel(user);

    expect(gateway.calls.filter((c) => c.method === "POST")).toHaveLength(0);
    expect(unread()).toBe(2);
  });

  it("shows loading, then the empty state", async () => {
    const pending = deferred();
    fakeGateway({ [NOTIFICATIONS]: () => pending.promise });
    render(<NotificationBell />);
    await openPanel(userEvent.setup());

    expect(
      within(panel()).queryByRole("status") ?? within(panel()).getByText(/loading/i),
    ).toBeInTheDocument();
    expect(panel()).not.toHaveTextContent(/no notifications|caught up|nothing/i);

    pending.resolve(inbox([]));
    await waitFor(() =>
      expect(panel()).toHaveTextContent(/no notifications|caught up|nothing|assigns you/i),
    );
    expect(items()).toHaveLength(0);
    expect(panel()).not.toHaveTextContent(/loading/i);
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("shows an error with a retry when the first load hits %s", async (_label, respond) => {
    const gateway = fakeGateway({ [NOTIFICATIONS]: respond });
    render(<NotificationBell />);
    const user = userEvent.setup();
    await openPanel(user);

    const alert = await within(panel()).findByRole("alert");
    expect(alert).not.toHaveTextContent(/boom|failed to fetch|TypeError/i);

    gateway.routes[NOTIFICATIONS] = list;
    await user.click(within(panel()).getByRole("button", { name: /try again|retry/i }));

    await waitFor(() => expect(items()).toHaveLength(3));
    expect(within(panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(unread()).toBe(2);
  });
});

describe("opening a notification", () => {
  it("goes to the task, closes the panel and drops the count before the reply", async () => {
    const pending = deferred();
    const { gateway, user } = await ready({ [READ(venueNote)]: () => pending.promise });

    await openItem(user, "Book the venue");

    const to = destination();
    expect(to.pathname).toBe(`/teams/${TEAM_ID}`);
    expect(to.searchParams.get("task")).toBe(venueNote.payload.taskId);
    expect(unread()).toBe(1);
    expect(gateway.callsTo(READ(venueNote))).toHaveLength(1);
    expect(gateway.callsTo(READ(venueNote))[0]!.credentials).toBe("include");
    await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());

    await openPanel(user);
    expect(itemFor("Book the venue")).not.toHaveTextContent(/unread/i);
    expect(itemFor("Draft the launch brief")).toHaveTextContent(/unread/i);

    await act(async () => pending.resolve(markedRead(venueNote)));
    expect(unread()).toBe(1);
  });

  it("uses the team in the notification", async () => {
    const teamId = "c0000000-0000-4000-8000-000000000001";
    const other = notification(6, "Order the badges", { teamId });
    const { user } = await ready(
      { [NOTIFICATIONS]: () => inbox([other]), [READ(other)]: () => markedRead(other) },
      1,
    );

    await openItem(user, "Order the badges");

    expect(destination().pathname).toBe(`/teams/${teamId}`);
  });

  it("navigates without a POST when it was already read", async () => {
    const { gateway, user } = await ready();

    await openItem(user, "File the invoices");

    expect(destination().searchParams.get("task")).toBe(oldNote.payload.taskId);
    expect(gateway.calls.filter((c) => c.method === "POST")).toHaveLength(0);
    expect(unread()).toBe(2);
  });

  it("posts once when opened again while the first request is pending", async () => {
    const pending = deferred();
    const { gateway, user } = await ready({ [READ(venueNote)]: () => pending.promise });

    await openItem(user, "Book the venue");
    await waitFor(() => expect(queryPanel()).not.toBeInTheDocument());
    await openItem(user, "Book the venue");

    expect(gateway.callsTo(READ(venueNote))).toHaveLength(1);
    expect(unread()).toBe(1);
  });

  it("posts once for two clicks landing before the panel closes", async () => {
    const pending = deferred();
    const { gateway, user } = await ready({ [READ(venueNote)]: () => pending.promise });
    await openPanel(user);
    const button = await waitFor(() => opener("Book the venue"));

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(gateway.callsTo(READ(venueNote))).toHaveLength(1);
    expect(unread()).toBe(1);
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
    ["a 404", () => apiError(404, "NOT_FOUND", "Notification not found")],
  ])("rolls back with a message after %s", async (_label, respond) => {
    const pending = deferred();
    const { user } = await ready({
      [READ(venueNote)]: async () => {
        await pending.promise;
        return respond();
      },
    });

    await openItem(user, "Book the venue");
    expect(unread()).toBe(1);
    await act(async () => pending.resolve(json(200, {})));

    await waitFor(() => expect(unread()).toBe(2));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/read/i);
    expect(alert).not.toHaveTextContent(/boom|failed to fetch|TypeError/i);
    await openPanel(user);
    expect(itemFor("Book the venue")).toHaveTextContent(/unread/i);
  });

  it("can be tried again after a failure", async () => {
    const { gateway, user } = await ready({ [READ(venueNote)]: serverError });
    await openItem(user, "Book the venue");
    await screen.findByRole("alert");

    gateway.routes[READ(venueNote)] = () => markedRead(venueNote);
    await openItem(user, "Book the venue");

    await waitFor(() => expect(gateway.callsTo(READ(venueNote))).toHaveLength(2));
    expect(unread()).toBe(1);
  });

  it("goes to login when marking read answers 401", async () => {
    fakeGateway({
      "GET /api/me": () => json(200, ada),
      [NOTIFICATIONS]: list,
      [READ(venueNote)]: expired,
    });
    render(
      <AppShell>
        <p>Page</p>
      </AppShell>,
    );
    await waitFor(() => expect(unread()).toBe(2));

    await openItem(userEvent.setup(), "Book the venue");

    await waitFor(() =>
      expect(navigations().some((href) => href.startsWith("/login?next="))).toBe(true),
    );
  });
});

describe("polling", () => {
  /** Lets timers run for `ms`, then lets fake responses be read. */
  async function tick(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    });
  }

  async function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await tick();
  }

  async function click(element: () => Element) {
    act(() => void fireEvent.click(element()));
    await tick();
  }

  beforeEach(() => {
    // setImmediate stays real, for `tick`.
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
  });

  async function start(routes: Parameters<typeof fakeGateway>[0] = {}) {
    const gateway = fakeGateway({ [NOTIFICATIONS]: list, ...routes });
    const view = render(<NotificationBell />);
    await tick();
    const polls = () => gateway.callsTo(NOTIFICATIONS).length;
    return { gateway, view, polls };
  }

  it("asks again every 15 seconds", async () => {
    const { polls } = await start();
    expect(polls()).toBe(1);

    await tick(14_900);
    expect(polls()).toBe(1);
    await tick(100);
    expect(polls()).toBe(2);
    await tick(15_000);
    expect(polls()).toBe(3);
  });

  it("stops while hidden and asks at once on becoming visible", async () => {
    const { polls } = await start();

    await setVisibility("hidden");
    await tick(120_000);
    expect(polls()).toBe(1);

    await setVisibility("visible");
    expect(polls()).toBe(2);
    await tick(15_000);
    expect(polls()).toBe(3);
  });

  it("does not poll in a tab that was never visible", async () => {
    visibility = "hidden";
    const { polls } = await start();
    const atLoad = polls();
    expect(atLoad).toBeLessThanOrEqual(1);

    await tick(120_000);
    expect(polls()).toBe(atLoad);

    await setVisibility("visible");
    expect(polls()).toBe(atLoad + 1);
  });

  it("never has two list requests at once", async () => {
    const pending = deferred();
    const { gateway, polls } = await start({ [NOTIFICATIONS]: () => pending.promise });

    await tick(60_000);
    await setVisibility("hidden");
    await setVisibility("visible");
    expect(polls()).toBe(1);

    gateway.routes[NOTIFICATIONS] = list;
    pending.resolve(list());
    await tick(15_000);
    await tick(15_000);
    expect(polls()).toBeGreaterThanOrEqual(2);
    expect(unread()).toBe(2);
  });

  it("stops when unmounted", async () => {
    const { view, polls } = await start();

    view.unmount();
    await tick(60_000);
    await setVisibility("visible");

    expect(polls()).toBe(1);
  });

  it("updates the count and announces a new arrival politely", async () => {
    const { gateway } = await start();
    expect(unread()).toBe(2);
    expect(politely()).not.toMatch(/new notification|assigned you/i);

    const fresh = notification(10, "Pack the demo kit");
    gateway.routes[NOTIFICATIONS] = () => inbox([fresh, ...all]);
    await tick(15_000);

    expect(unread()).toBe(3);
    expect(politely()).toMatch(/new notification|assigned you|3 unread/i);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["a server error", serverError],
    ["a network failure", networkFailure],
  ])("keeps the last data quietly after %s", async (_label, respond) => {
    const { gateway, polls } = await start();

    gateway.routes[NOTIFICATIONS] = respond;
    await tick(15_000);

    expect(polls()).toBe(2);
    expect(unread()).toBe(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await click(bell);
    expect(items()).toHaveLength(3);
    expect(within(panel()).queryByRole("alert")).not.toBeInTheDocument();

    gateway.routes[NOTIFICATIONS] = () => inbox([venueNote], 1);
    await tick(15_000);
    expect(unread()).toBe(1);
  });

  it("goes to login when a poll answers 401", async () => {
    const gateway = fakeGateway({ "GET /api/me": () => json(200, ada), [NOTIFICATIONS]: list });
    render(
      <AppShell>
        <p>Page</p>
      </AppShell>,
    );
    await tick();
    await tick();
    expect(unread()).toBe(2);

    gateway.routes[NOTIFICATIONS] = expired;
    await tick(15_000);

    expect(destination().pathname).toBe("/login");
    expect(destination().searchParams.get("next")).toBe("/teams");
  });

  async function openVenue() {
    await click(bell);
    await click(() => opener("Book the venue"));
  }

  it("does not bring back unread from a poll made while marking read", async () => {
    const pending = deferred();
    const { polls } = await start({ [READ(venueNote)]: () => pending.promise });
    await openVenue();
    expect(unread()).toBe(1);

    await tick(15_000); // the server still says unread
    expect(polls()).toBe(2);
    expect(unread()).toBe(1);
    await click(bell);
    expect(itemFor("Book the venue")).not.toHaveTextContent(/unread/i);
  });

  it("does not bring it back from a poll sent before and answered after", async () => {
    const stale = deferred();
    const { gateway } = await start({ [READ(venueNote)]: () => markedRead(venueNote) });
    gateway.routes[NOTIFICATIONS] = () => stale.promise;
    await tick(15_000);

    await openVenue();
    stale.resolve(list());
    await tick();

    expect(unread()).toBe(1);
    await click(bell);
    expect(itemFor("Book the venue")).not.toHaveTextContent(/unread/i);
  });

  it("counts a new arrival correctly while marking read is pending", async () => {
    const pending = deferred();
    const { gateway } = await start({ [READ(venueNote)]: () => pending.promise });
    await openVenue();

    const fresh = notification(10, "Pack the demo kit");
    gateway.routes[NOTIFICATIONS] = () => inbox([fresh, ...all]);
    await tick(15_000);
    expect(unread()).toBe(2);

    pending.resolve(markedRead(venueNote));
    await tick();
    expect(unread()).toBe(2);

    const read = { ...venueNote, readAt: "2026-12-16T10:00:00.000Z" };
    gateway.routes[NOTIFICATIONS] = () => inbox([fresh, read, briefNote, oldNote]);
    await tick(15_000);
    expect(unread()).toBe(2);
    expect(navigations()).toHaveLength(1);
  });
});
