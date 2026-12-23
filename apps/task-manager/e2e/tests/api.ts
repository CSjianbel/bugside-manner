// A minimal browser stand-in for the gateway: it keeps the session cookie.
// All data is made up.
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { GATEWAY_URL } from "./helpers.js";

export const PASSWORD = "correct-horse-battery";

export type ApiResponse = {
  status: number;
  headers: Headers;
  /** Parsed JSON, or undefined for an empty body. */
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export class Browser {
  private cookie = "";

  async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<ApiResponse> {
    const res = await fetch(`${GATEWAY_URL}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const set of res.headers.getSetCookie()) {
      const pair = set.split(";")[0]!;
      this.cookie = pair.endsWith("=") ? "" : pair;
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined };
  }

  get = (path: string) => this.request("GET", path);
  post = (path: string, body?: unknown, headers?: Record<string, string>) =>
    this.request("POST", path, body, headers);
  patch = (path: string, body: unknown) => this.request("PATCH", path, body);
  delete = (path: string) => this.request("DELETE", path);
}

export type Person = { browser: Browser; id: string; email: string; name: string };

export async function register(name: string): Promise<Person> {
  const browser = new Browser();
  const email = `e2e-${randomUUID()}@example.test`;
  const res = await browser.post("/api/auth/register", { email, name, password: PASSWORD });
  expect(res.status).toBe(201);
  return { browser, id: res.body.user.id, email, name };
}

/** A team owned by `owner`, with `members` added by email. */
export async function createTeam(owner: Person, ...members: Person[]): Promise<string> {
  const team = await owner.browser.post("/api/teams", { name: "Launch crew" });
  expect(team.status).toBe(201);
  for (const member of members) {
    const added = await owner.browser.post(`/api/teams/${team.body.id}/members`, {
      email: member.email,
    });
    expect(added.status).toBe(201);
  }
  return team.body.id;
}

export async function createTask(person: Person, teamId: string, title: string): Promise<string> {
  const res = await person.browser.post("/api/tasks", { teamId, title });
  expect(res.status).toBe(201);
  return res.body.id;
}
