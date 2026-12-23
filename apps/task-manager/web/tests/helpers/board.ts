/**
 * Contract-checked task fixtures and screen queries for the board tests.
 * All data is made up.
 */
import {
  ApiTaskListResponse,
  ApiTaskResponse,
  ApiUpdateTaskBody,
} from "@task-manager/shared/contracts";
import { render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { TeamBoard } from "@/components/board/team-board";
import { MeContext } from "@/components/shell/me-context";
import { ada, apiError, fakeGateway, json, type Call } from "./api";
import { bo, member, memberList, team, TEAM_ID } from "./teams";

export type Task = ReturnType<typeof task>;

export function task(n: number, title: string, overrides: Record<string, unknown> = {}) {
  return ApiTaskResponse.parse({
    id: `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    teamId: TEAM_ID,
    title,
    description: null,
    status: "TODO",
    creatorId: ada.id,
    assigneeId: null,
    dueDate: null,
    createdAt: `2026-12-1${n % 5}T09:00:00.000Z`,
    updatedAt: "2026-12-15T09:00:00.000Z",
    ...overrides,
  });
}

export const brief = task(1, "Draft the launch brief", {
  assigneeId: bo.id,
  description: "Two pages at most.",
  dueDate: "2026-12-20",
});
export const venue = task(2, "Book the venue", { status: "IN_PROGRESS", assigneeId: ada.id });
export const invoices = task(3, "File the invoices", { status: "DONE" });

export const LIST = "GET /api/tasks";
export const CREATE = "POST /api/tasks";
export const MEMBERS = `GET /api/teams/${TEAM_ID}/members`;
export const PATCH = (t: { id: string }) => `PATCH /api/tasks/${t.id}`;
export const GET = (t: { id: string }) => `GET /api/tasks/${t.id}`;

export const taskList = (...items: Task[]) =>
  ApiTaskListResponse.parse({ items, truncated: false });

/** The list of a team with more tasks than the service returns: these are the newest. */
export const truncatedList = (...items: Task[]) =>
  ApiTaskListResponse.parse({ items, truncated: true });

/** What the service would answer to this PATCH. */
export function patched(t: Task, call: Call): Task {
  return ApiTaskResponse.parse({
    ...t,
    ...ApiUpdateTaskBody.parse(call.body),
    updatedAt: "2026-12-16T10:00:00.000Z",
  });
}

export const serverError = () => apiError(500, "INTERNAL", "boom: stack trace");

type Routes = Parameters<typeof fakeGateway>[0];

/** A gateway with a team of Ada (me) and Bo, these tasks, and working PATCHes. */
export function boardGateway(tasks: Task[] = [brief, venue, invoices], extra: Routes = {}) {
  const store = new Map(tasks.map((t) => [t.id, t]));
  const routes: Routes = {
    [LIST]: () => json(200, taskList(...store.values())),
    [MEMBERS]: () => json(200, memberList(member(ada, "OWNER"), member(bo, "MEMBER"))),
    "GET /api/teams": () => json(200, { items: [team(TEAM_ID, "Launch crew")] }),
  };
  for (const t of tasks) {
    routes[GET(t)] = () => json(200, store.get(t.id));
    routes[PATCH(t)] = (call) => {
      const next = patched(store.get(t.id)!, call);
      store.set(t.id, next);
      return json(200, next);
    };
  }
  return fakeGateway({ ...routes, ...extra });
}

export const renderBoard = () =>
  render(
    createElement(
      MeContext.Provider,
      { value: ada },
      createElement(TeamBoard, { teamId: TEAM_ID }),
    ),
  );

// `hidden: true` so the board stays queryable behind an open (modal) sheet.
const COLUMNS = { todo: /^to ?do\b/i, doing: /^in progress\b/i, done: /^done\b/i };
export const column = (key: keyof typeof COLUMNS) =>
  screen.getByRole("region", { name: COLUMNS[key], hidden: true });

export const cards = (key: keyof typeof COLUMNS) =>
  within(column(key)).queryAllByRole("listitem", { hidden: true });

export const titleIn = (key: keyof typeof COLUMNS, title: string) =>
  within(column(key)).queryByText(title);

export const loaded = () => screen.findByText(brief.title);

/** The button or link that opens a task: its accessible name is exactly the title. */
export const opener = (title: string) =>
  screen.queryByRole("button", { name: title }) ?? screen.getByRole("link", { name: title });

export const card = (title: string) => opener(title).closest("li")!;

export const statusTrigger = (title: string) => {
  const trigger = within(card(title))
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-haspopup") === "menu");
  if (!trigger) throw new Error(`No status menu button on "${title}"`);
  return trigger;
};

/** Is this said anywhere in the element, as text or as an accessible label? */
export function says(element: Element, pattern: RegExp): boolean {
  const labels = [element, ...element.querySelectorAll("*")].flatMap((node) =>
    ["aria-label", "title", "alt"].map((name) => node.getAttribute(name) ?? ""),
  );
  return pattern.test([element.textContent ?? "", ...labels].join(" | "));
}
