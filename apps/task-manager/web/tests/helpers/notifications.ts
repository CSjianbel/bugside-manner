/**
 * Contract-checked notification fixtures and bell queries. All data is made up.
 */
import {
  ApiNotificationListResponse,
  ApiNotificationResponse,
} from "@task-manager/shared/contracts";
import { screen, within } from "@testing-library/react";
import { ada, json } from "./api";
import { bo, cy, TEAM_ID } from "./teams";

const uuid = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function notification(
  n: number,
  taskTitle: string,
  { readAt = null as string | null, by = bo, teamId = TEAM_ID, taskId = uuid("a", n) } = {},
) {
  return ApiNotificationResponse.parse({
    id: uuid("b", n),
    userId: ada.id,
    type: "TASK_ASSIGNED",
    payload: { taskId, teamId, taskTitle, assignedById: by.id, assignedByName: by.name },
    readAt,
    createdAt: `2026-12-15T${String(n).padStart(2, "0")}:00:00.000Z`,
  });
}

export type Notification = ReturnType<typeof notification>;

export const venueNote = notification(9, "Book the venue");
export const briefNote = notification(8, "Draft the launch brief", { by: cy });
export const oldNote = notification(7, "File the invoices", {
  readAt: "2026-12-15T08:00:00.000Z",
});

export const NOTIFICATIONS = "GET /api/notifications";
export const READ = (n: { id: string }) => `POST /api/notifications/${n.id}/read`;

/** The list answer; `unreadCount` defaults to the unread items given. */
export function inbox(
  items: Notification[],
  unreadCount = items.filter((item) => !item.readAt).length,
) {
  return json(200, ApiNotificationListResponse.parse({ items, unreadCount }));
}

export const markedRead = (n: Notification) =>
  json(200, ApiNotificationResponse.parse({ ...n, readAt: "2026-12-16T10:00:00.000Z" }));

/** `hidden: true`: the panel may be modal, hiding the rest of the page. */
export const bell = () => screen.getByRole("button", { name: /^notifications\b/i, hidden: true });

/** The count the bell's accessible name announces; 0 when it mentions none. */
export function unread(): number {
  const name = bell().getAttribute("aria-label") ?? bell().textContent ?? "";
  const match = /(\d+)\s*unread/i.exec(name);
  return match ? Number(match[1]) : 0;
}

export const panel = () => screen.getByRole("dialog", { name: /notifications/i });
export const queryPanel = () => screen.queryByRole("dialog", { name: /notifications/i });
export const items = () => within(panel()).queryAllByRole("listitem");

export function itemFor(title: string) {
  const found = items().find((item) => item.textContent?.includes(title));
  if (!found) throw new Error(`No notification about "${title}"`);
  return found;
}

/** The button or link that opens the notification. */
export const opener = (title: string) =>
  within(itemFor(title)).queryByRole("button") ?? within(itemFor(title)).getByRole("link");

/** Everything a screen reader would be told politely. */
export const politely = () =>
  [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
    .map((region) => region.textContent ?? "")
    .join(" | ");
