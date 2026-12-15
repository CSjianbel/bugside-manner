/**
 * Slice 5: notification routes.
 * Written from docs/contracts.md sections 1, 2 and 5 and the shared notify contracts.
 */
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiNotificationListResponse, ApiNotificationResponse } from "@task-manager/shared";
import { json, signSessionToken, testApp, USER, type Responder } from "./helpers.js";

const REQUEST_ID = "gw-test-request-0005";

const TEAM_ID = "0c9e4b7a-2d51-4f38-9a6c-71e8d3b5f204";
const TASK_ID = "5a1d8e3c-7b24-4c96-8f10-2e9b6a4d7c31";
const NOTE_ID = "9e2f6b10-4a7d-4c85-b3e1-6d0a8f5c2e47";
const OTHER_ID = "b7d2e9a4-1c6f-4e3b-9a58-0d4c2f7e6b13";

const NOTE = {
  id: NOTE_ID,
  userId: USER.id,
  type: "TASK_ASSIGNED",
  payload: {
    taskId: TASK_ID,
    teamId: TEAM_ID,
    taskTitle: "Paint the fictional rocket",
    assignedById: OTHER_ID,
    assignedByName: "Grace Fictional",
  },
  readAt: null,
  createdAt: "2026-12-15T09:30:00.000Z",
};
const LIST = { items: [NOTE], unreadCount: 3 };

type Method = "get" | "post" | "patch" | "delete";
type Route = {
  label: string;
  method: Method;
  path: string;
  upstreamPath: string;
  reply: Record<string, unknown>;
  schema: { safeParse: (v: unknown) => { success: boolean } };
};

const ROUTES: Route[] = [
  {
    label: "GET /api/notifications",
    method: "get",
    path: "/api/notifications?unread=true&limit=10",
    upstreamPath: "/notifications?unread=true&limit=10",
    reply: LIST,
    schema: ApiNotificationListResponse,
  },
  {
    label: "POST /api/notifications/:id/read",
    method: "post",
    path: `/api/notifications/${NOTE_ID}/read`,
    upstreamPath: `/notifications/${NOTE_ID}/read`,
    reply: { ...NOTE, readAt: "2026-12-15T10:00:00.000Z" },
    schema: ApiNotificationResponse,
  },
];

const cookie = async () => `session=${await signSessionToken()}`;

async function send(
  app: ReturnType<typeof testApp>["app"],
  route: Pick<Route, "method" | "path">,
  session?: string,
) {
  const base = request(app)[route.method](route.path);
  return base.set("x-request-id", REQUEST_ID).set("cookie", session ?? (await cookie()));
}

describe.each(ROUTES)("$label", (route) => {
  const notify: Responder = () => json(200, route.reply);

  it("is 200 with the notify service's answer", async () => {
    const { app } = testApp({ notify });
    const res = await send(app, route);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(route.reply);
    expect(route.schema.safeParse(res.body).success).toBe(true);
  });

  it("calls notify once with method, path, x-user-id, request ID and no body", async () => {
    const { app, calls } = testApp({ notify });
    const base = request(app)[route.method](route.path);
    await base
      .set("cookie", await cookie())
      .set("x-request-id", REQUEST_ID)
      .set("x-user-id", OTHER_ID); // spoofed: must be ignored

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      service: "notify",
      method: route.method.toUpperCase(),
      path: route.upstreamPath,
    });
    expect(calls[0]?.body).toBeUndefined();
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
    expect(calls[0]?.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it.each([
    ["no cookie", ""],
    ["a cookie that is not a JWT", "session=not-a-jwt"],
  ])("is 401 with %s, without calling notify", async (_label, session) => {
    const { app, calls } = testApp({ notify });
    const res = await send(app, route, session);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", requestId: REQUEST_ID });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [400, "VALIDATION_FAILED"],
    [404, "NOT_FOUND"],
  ])("passes an upstream %i %s through", async (status, code) => {
    const error = { code, message: "Made-up upstream message" };
    const { app } = testApp({
      notify: () => json(status, { error: { ...error, requestId: "notify-internal-id-99" } }),
    });
    const res = await send(app, route);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { ...error, requestId: REQUEST_ID } });
  });

  const broken: [string, Responder][] = [
    [
      "notify answers 500",
      () => json(500, { error: { code: "INTERNAL", message: "secret internal detail" } }),
    ],
    [
      "notify answers 503",
      () => json(503, { error: { code: "INTERNAL", message: "secret internal detail" } }),
    ],
    [
      "the connection fails",
      () => {
        throw new TypeError("fetch failed: secret internal detail");
      },
    ],
    [
      "the request times out",
      () => {
        throw new DOMException("secret internal detail", "TimeoutError");
      },
    ],
    ["the success body has the wrong shape", () => json(200, { oops: "secret internal detail" })],
    ["the success body is not JSON", () => new Response("secret internal detail", { status: 200 })],
    ["the success body is null", () => json(200, null)],
    [
      "the success body has an extra field",
      () => json(200, { ...route.reply, extra: "secret internal detail" }),
    ],
  ];

  it.each(broken)("is 502 UPSTREAM_ERROR, leaking nothing, when %s", async (_label, respond) => {
    const { app } = testApp({ notify: respond });
    const res = await send(app, route);

    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({ code: "UPSTREAM_ERROR", requestId: REQUEST_ID });
    expect(res.text).not.toContain("secret internal detail");
  });
});

describe("GET /api/notifications query", () => {
  const query = (calls: { path: string }[]) => {
    const [path = "", qs = ""] = (calls[0]?.path ?? "").split("?");
    return { path, params: Object.fromEntries(new URLSearchParams(qs)) };
  };
  const list = () => testApp({ notify: () => json(200, LIST) });

  it("forwards unread and limit, and drops userId and unknown keys", async () => {
    const { app, calls } = list();
    const res = await send(app, {
      method: "get",
      path: `/api/notifications?unread=false&limit=7&userId=${OTHER_ID}&x=1`,
    });

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(query(calls)).toEqual({
      path: "/notifications",
      params: { unread: "false", limit: "7" },
    });
    expect(calls[0]?.path).not.toContain(OTHER_ID);
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
  });

  it("forwards no userId or unknown keys when there are no params", async () => {
    const { app, calls } = list();
    await send(app, { method: "get", path: `/api/notifications?userId=${OTHER_ID}&x=1` });

    const { path, params } = query(calls);
    expect(path).toBe("/notifications");
    expect(Object.keys(params).filter((k) => k !== "limit")).toEqual([]);
    expect(params.limit === undefined || params.limit === "50").toBe(true);
  });

  it.each([
    ["limit 1", "limit=1", "1"],
    ["limit 100", "limit=100", "100"],
  ])("accepts %s", async (_label, qs, limit) => {
    const { app, calls } = list();
    const res = await send(app, { method: "get", path: `/api/notifications?${qs}` });

    expect(res.status).toBe(200);
    expect(query(calls).params.limit).toBe(limit);
  });

  it.each([
    ["unread=abc", "unread=abc", "unread"],
    ["unread=TRUE", "unread=TRUE", "unread"],
    ["unread=1", "unread=1", "unread"],
    ["unread empty", "unread=", "unread"],
    ["unread repeated", "unread=true&unread=false", "unread"],
    ["limit=0", "limit=0", "limit"],
    ["limit=101", "limit=101", "limit"],
    ["limit=-1", "limit=-1", "limit"],
    ["limit=abc", "limit=abc", "limit"],
    ["limit=1.5", "limit=1.5", "limit"],
    ["limit repeated", "limit=5&limit=6", "limit"],
  ])("is 400 for %s, without calling notify", async (_label, qs, field) => {
    const { app, calls } = list();
    const res = await send(app, { method: "get", path: `/api/notifications?${qs}` });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details.fieldErrors[field]).toEqual(expect.any(Array));
    expect(calls).toHaveLength(0);
  });
});

describe("POST /api/notifications/:id/read id param", () => {
  it.each([
    "7",
    "not-a-uuid",
    `${NOTE_ID}x`,
    `${NOTE_ID}%2F..%2F..%2Fusers`,
    `${NOTE_ID}%2Fread`,
    "..%2Fteams",
    `${NOTE_ID}%3Fx%3D1`,
  ])("is 400 for id %s, without calling notify", async (id) => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "post", path: `/api/notifications/${id}/read` });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(calls).toHaveLength(0);
  });
});

describe("upstream notification responses with internal fields", () => {
  it.each([
    ["dedupeKey", { ...NOTE, dedupeKey: "secret internal detail" }],
    ["requestId", { ...NOTE, requestId: "secret internal detail" }],
  ])("is 502 when a notification carries %s", async (_label, reply) => {
    const { app } = testApp({ notify: () => json(200, reply) });
    const res = await send(app, { method: "post", path: `/api/notifications/${NOTE_ID}/read` });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.text).not.toContain("secret internal detail");
  });

  it("is 502 when a listed notification carries dedupeKey", async () => {
    const { app } = testApp({
      notify: () =>
        json(200, { items: [{ ...NOTE, dedupeKey: "secret internal detail" }], unreadCount: 1 }),
    });
    const res = await send(app, { method: "get", path: "/api/notifications" });

    expect(res.status).toBe(502);
    expect(res.text).not.toContain("secret internal detail");
  });

  it.each([
    ["a negative unreadCount", { items: [], unreadCount: -1 }],
    ["a missing unreadCount", { items: [] }],
    ["a bare array", [NOTE]],
  ])("is 502 for a list with %s", async (_label, reply) => {
    const { app } = testApp({ notify: () => json(200, reply) });
    const res = await send(app, { method: "get", path: "/api/notifications" });
    expect(res.status).toBe(502);
  });
});

describe("routes that do not exist", () => {
  it.each<[Method, string]>([
    ["post", "/api/notifications"],
    ["delete", "/api/notifications"],
    ["delete", `/api/notifications/${NOTE_ID}`],
    ["get", `/api/notifications/${NOTE_ID}/read`],
    ["patch", `/api/notifications/${NOTE_ID}`],
  ])("%s %s is 404", async (method, path) => {
    const { app, calls } = testApp();
    const res = await send(app, { method, path });

    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("malformed percent-encoded path parameter", () => {
  it("is 400 VALIDATION_FAILED on a task route, without calling tasks", async () => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "get", path: "/api/tasks/%E0%A4%A" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(calls).toHaveLength(0);
  });
});
