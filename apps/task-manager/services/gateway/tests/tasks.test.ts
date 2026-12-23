/**
 * Slice 4: task routes.
 * Written from docs/contracts.md sections 1, 2 and 4 and the shared task contracts.
 */
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiTaskListResponse, ApiTaskResponse } from "@task-manager/shared";
import { json, signSessionToken, testApp, USER, type Responder } from "./helpers.js";

const REQUEST_ID = "gw-test-request-0004";

const TEAM_ID = "0c9e4b7a-2d51-4f38-9a6c-71e8d3b5f204";
const TASK_ID = "5a1d8e3c-7b24-4c96-8f10-2e9b6a4d7c31";
const OTHER_ID = "b7d2e9a4-1c6f-4e3b-9a58-0d4c2f7e6b13";

const TASK = {
  id: TASK_ID,
  teamId: TEAM_ID,
  title: "Paint the fictional rocket",
  description: "Use the blue paint",
  status: "TODO",
  creatorId: USER.id,
  assigneeId: null,
  dueDate: "2026-12-31",
  createdAt: "2026-12-15T09:30:00.000Z",
  updatedAt: "2026-12-15T09:30:00.000Z",
};

type Method = "get" | "post" | "patch" | "delete";
type Route = {
  label: string;
  method: Method;
  path: string;
  upstreamPath: string;
  body?: Record<string, unknown>;
  status: number;
  reply: unknown;
  schema: { safeParse: (v: unknown) => { success: boolean } };
};

const ROUTES: Route[] = [
  {
    label: "GET /api/tasks",
    method: "get",
    path: `/api/tasks?teamId=${TEAM_ID}`,
    upstreamPath: `/tasks?teamId=${TEAM_ID}`,
    status: 200,
    reply: { items: [TASK], truncated: true },
    schema: ApiTaskListResponse,
  },
  {
    label: "POST /api/tasks",
    method: "post",
    path: "/api/tasks",
    upstreamPath: "/tasks",
    body: {
      teamId: TEAM_ID,
      title: TASK.title,
      description: "Use the blue paint",
      dueDate: "2026-12-31",
    },
    status: 201,
    reply: TASK,
    schema: ApiTaskResponse,
  },
  {
    label: "GET /api/tasks/:id",
    method: "get",
    path: `/api/tasks/${TASK_ID}`,
    upstreamPath: `/tasks/${TASK_ID}`,
    status: 200,
    reply: TASK,
    schema: ApiTaskResponse,
  },
  {
    label: "PATCH /api/tasks/:id",
    method: "patch",
    path: `/api/tasks/${TASK_ID}`,
    upstreamPath: `/tasks/${TASK_ID}`,
    body: { title: "Paint it red", status: "IN_PROGRESS" },
    status: 200,
    reply: { ...TASK, title: "Paint it red", status: "IN_PROGRESS" },
    schema: ApiTaskResponse,
  },
  {
    label: "POST /api/tasks/:id/assign",
    method: "post",
    path: `/api/tasks/${TASK_ID}/assign`,
    upstreamPath: `/tasks/${TASK_ID}/assign`,
    body: { assigneeId: OTHER_ID },
    status: 200,
    reply: { ...TASK, assigneeId: OTHER_ID },
    schema: ApiTaskResponse,
  },
];

const cookie = async () => `session=${await signSessionToken()}`;

async function send(
  app: ReturnType<typeof testApp>["app"],
  route: Pick<Route, "method" | "path" | "body">,
  session?: string,
) {
  const base = request(app)[route.method](route.path);
  const req = base.set("x-request-id", REQUEST_ID).set("cookie", session ?? (await cookie()));
  return route.body === undefined ? req : req.send(route.body);
}

describe.each(ROUTES)("$label", (route) => {
  const tasks: Responder = () => json(route.status, route.reply);

  it(`is ${route.status} with the tasks service's answer`, async () => {
    const { app } = testApp({ tasks });
    const res = await send(app, route);

    expect(res.status).toBe(route.status);
    expect(res.body).toEqual(route.reply);
    expect(route.schema.safeParse(res.body).success).toBe(true);
  });

  it("calls tasks once with method, path, x-user-id, request ID and body", async () => {
    const { app, calls } = testApp({ tasks });
    const base = request(app)[route.method](route.path);
    const req = base
      .set("cookie", await cookie())
      .set("x-request-id", REQUEST_ID)
      .set("x-user-id", OTHER_ID); // spoofed: must be ignored
    await (route.body === undefined ? req : req.send(route.body));

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      service: "tasks",
      method: route.method.toUpperCase(),
      path: route.upstreamPath,
    });
    expect(calls[0]?.body).toEqual(route.body);
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
    expect(calls[0]?.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it.each([
    ["no cookie", ""],
    ["a cookie that is not a JWT", "session=not-a-jwt"],
  ])("is 401 with %s, without calling tasks", async (_label, session) => {
    const { app, calls } = testApp({ tasks });
    const res = await send(app, route, session);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", requestId: REQUEST_ID });
    expect(calls).toHaveLength(0);
  });

  const details = { formErrors: [], fieldErrors: { title: ["Enter a title"] } };
  it.each([
    [400, "VALIDATION_FAILED", details],
    [404, "NOT_FOUND", undefined],
    [422, "ASSIGNEE_NOT_MEMBER", undefined],
  ])("passes an upstream %i %s through", async (status, code, d) => {
    const error = { code, message: "Made-up upstream message", ...(d && { details: d }) };
    const { app } = testApp({
      tasks: () => json(status, { error: { ...error, requestId: "tasks-internal-id-99" } }),
    });
    const res = await send(app, route);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { ...error, requestId: REQUEST_ID } });
  });

  const broken: [string, Responder][] = [
    [
      "tasks answers 500",
      () => json(500, { error: { code: "INTERNAL", message: "secret internal detail" } }),
    ],
    [
      "tasks answers 503",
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
    [
      "the success body has the wrong shape",
      () => json(route.status, { oops: "secret internal detail" }),
    ],
    [
      "the success body is not JSON",
      () => new Response("secret internal detail", { status: route.status }),
    ],
  ];

  it.each(broken)("is 502 UPSTREAM_ERROR, leaking nothing, when %s", async (_label, respond) => {
    const { app } = testApp({ tasks: respond });
    const res = await send(app, route);

    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({ code: "UPSTREAM_ERROR", requestId: REQUEST_ID });
    expect(res.text).not.toContain("secret internal detail");
  });
});

describe("GET /api/tasks query", () => {
  const query = (calls: { path: string }[]) => {
    const [path = "", qs = ""] = (calls[0]?.path ?? "").split("?");
    return { path, params: Object.fromEntries(new URLSearchParams(qs)) };
  };

  it("forwards teamId, status and assigneeId, and drops unknown keys", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, { items: [], truncated: false }) });
    const res = await send(app, {
      method: "get",
      path: `/api/tasks?teamId=${TEAM_ID}&status=DONE&assigneeId=${OTHER_ID}&creatorId=${USER.id}&limit=5&x=1`,
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], truncated: false });
    expect(calls).toHaveLength(1);
    expect(query(calls)).toEqual({
      path: "/tasks",
      params: { teamId: TEAM_ID, status: "DONE", assigneeId: OTHER_ID },
    });
  });

  it("forwards only teamId when the filters are absent", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, { items: [], truncated: false }) });
    await send(app, { method: "get", path: `/api/tasks?teamId=${TEAM_ID}&zzz=1` });
    expect(query(calls)).toEqual({ path: "/tasks", params: { teamId: TEAM_ID } });
  });

  it.each([
    ["no teamId", ""],
    ["a bad teamId", "?teamId=7"],
    ["an encoded-slash teamId", `?teamId=${TEAM_ID}%2F..%2Fusers`],
    ["a bad status", `?teamId=${TEAM_ID}&status=todo`],
    ["an unknown status", `?teamId=${TEAM_ID}&status=ARCHIVED`],
    ["a bad assigneeId", `?teamId=${TEAM_ID}&assigneeId=nobody`],
  ])("is 400 for %s, without calling tasks", async (_label, qs) => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "get", path: `/api/tasks${qs}` });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details.fieldErrors).toEqual(expect.any(Object));
    expect(calls).toHaveLength(0);
  });

  it("reports the failing field", async () => {
    const { app } = testApp();
    const res = await send(app, {
      method: "get",
      path: `/api/tasks?teamId=${TEAM_ID}&status=nope`,
    });
    expect(res.body.error.details.fieldErrors.status).toEqual(expect.any(Array));
  });
});

describe("POST /api/tasks body", () => {
  it("forwards the parsed body: trimmed title, empty description -> null, unknown keys stripped", async () => {
    const { app, calls } = testApp({ tasks: () => json(201, TASK) });
    const res = await send(app, {
      method: "post",
      path: "/api/tasks",
      body: {
        teamId: TEAM_ID,
        title: "  Paint the fictional rocket  ",
        description: "   ",
        status: "DONE",
        assigneeId: OTHER_ID,
        creatorId: OTHER_ID,
      },
    });

    expect(res.status).toBe(201);
    expect(calls[0]?.body).toEqual({
      teamId: TEAM_ID,
      title: "Paint the fictional rocket",
      description: null,
    });
  });

  it("forwards only teamId and title when the optional fields are absent", async () => {
    const { app, calls } = testApp({ tasks: () => json(201, TASK) });
    await send(app, {
      method: "post",
      path: "/api/tasks",
      body: { teamId: TEAM_ID, title: "Do it" },
    });
    expect(calls[0]?.body).toEqual({ teamId: TEAM_ID, title: "Do it" });
  });

  it("forwards a null dueDate", async () => {
    const { app, calls } = testApp({ tasks: () => json(201, TASK) });
    await send(app, {
      method: "post",
      path: "/api/tasks",
      body: { teamId: TEAM_ID, title: "Do it", dueDate: null },
    });
    expect(calls[0]?.body).toEqual({ teamId: TEAM_ID, title: "Do it", dueDate: null });
  });

  const bad: [string, Record<string, unknown>, string][] = [
    ["no teamId", { title: "x" }, "teamId"],
    ["a bad teamId", { teamId: "7", title: "x" }, "teamId"],
    ["no title", { teamId: TEAM_ID }, "title"],
    ["a blank title", { teamId: TEAM_ID, title: "   " }, "title"],
    ["a 201-character title", { teamId: TEAM_ID, title: "x".repeat(201) }, "title"],
    ["a numeric title", { teamId: TEAM_ID, title: 5 }, "title"],
    [
      "a 10001-character description",
      { teamId: TEAM_ID, title: "x", description: "d".repeat(10_001) },
      "description",
    ],
    ["a bad dueDate", { teamId: TEAM_ID, title: "x", dueDate: "15/12/2026" }, "dueDate"],
    ["an impossible dueDate", { teamId: TEAM_ID, title: "x", dueDate: "2026-02-30" }, "dueDate"],
    [
      "a timestamp dueDate",
      { teamId: TEAM_ID, title: "x", dueDate: "2026-12-15T00:00:00.000Z" },
      "dueDate",
    ],
  ];

  it.each(bad)("is 400 for %s, without calling tasks", async (_label, body, field) => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "post", path: "/api/tasks", body });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details.fieldErrors[field]).toEqual(expect.any(Array));
    expect(calls).toHaveLength(0);
  });

  it("accepts a 200-character title", async () => {
    const { app, calls } = testApp({ tasks: () => json(201, TASK) });
    const res = await send(app, {
      method: "post",
      path: "/api/tasks",
      body: { teamId: TEAM_ID, title: "x".repeat(200) },
    });
    expect(res.status).toBe(201);
    expect(calls).toHaveLength(1);
  });
});

describe("PATCH /api/tasks/:id body", () => {
  const patch = (body: unknown) => ({
    method: "patch" as const,
    path: `/api/tasks/${TASK_ID}`,
    body: body as Record<string, unknown>,
  });

  it("forwards the parsed body: trimmed title, empty description -> null", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, TASK) });
    const res = await send(app, patch({ title: "  New title ", description: "" }));

    expect(res.status).toBe(200);
    expect(calls[0]?.body).toEqual({ title: "New title", description: null });
  });

  it("forwards nulls that clear description and dueDate", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, TASK) });
    await send(app, patch({ description: null, dueDate: null }));
    expect(calls[0]?.body).toEqual({ description: null, dueDate: null });
  });

  it.each([
    ["assigneeId (cannot be sneaked in)", { title: "x", assigneeId: OTHER_ID }],
    ["only assigneeId", { assigneeId: OTHER_ID }],
    ["teamId", { teamId: TEAM_ID, title: "x" }],
    ["creatorId", { creatorId: OTHER_ID }],
    ["an unknown key", { title: "x", colour: "red" }],
    ["an empty body", {}],
    ["a blank title", { title: "  " }],
    ["a 201-character title", { title: "x".repeat(201) }],
    ["a bad status", { status: "FINISHED" }],
    ["a lowercase status", { status: "done" }],
    ["a bad dueDate", { dueDate: "tomorrow" }],
    ["a null title", { title: null }],
  ])("is 400 for %s, without calling tasks", async (_label, body) => {
    const { app, calls } = testApp();
    const res = await send(app, patch(body));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details).toBeDefined();
    expect(calls).toHaveLength(0);
  });

  it("is 400 for a body that is not an object", async () => {
    const { app, calls } = testApp();
    const res = await request(app)
      .patch(`/api/tasks/${TASK_ID}`)
      .set("cookie", await cookie())
      .set("content-type", "application/json")
      .send("[1]");
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});

describe("POST /api/tasks/:id/assign body", () => {
  const assign = (body: Record<string, unknown>) => ({
    method: "post" as const,
    path: `/api/tasks/${TASK_ID}/assign`,
    body,
  });

  it("forwards a null assigneeId (unassign)", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, TASK) });
    const res = await send(app, assign({ assigneeId: null }));

    expect(res.status).toBe(200);
    expect(calls[0]?.body).toEqual({ assigneeId: null });
  });

  it("strips unknown keys", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, TASK) });
    await send(app, assign({ assigneeId: OTHER_ID, status: "DONE" }));
    expect(calls[0]?.body).toEqual({ assigneeId: OTHER_ID });
  });

  it.each([
    ["no assigneeId", {}],
    ["a bad assigneeId", { assigneeId: "bob" }],
    ["a numeric assigneeId", { assigneeId: 7 }],
    ["an empty-string assigneeId", { assigneeId: "" }],
  ])("is 400 for %s, without calling tasks", async (_label, body) => {
    const { app, calls } = testApp();
    const res = await send(app, assign(body));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.fieldErrors.assigneeId).toEqual(expect.any(Array));
    expect(calls).toHaveLength(0);
  });
});

describe("task id params", () => {
  const badIds = [
    "7",
    "not-a-uuid",
    `${TASK_ID}x`,
    `${TASK_ID}%2F..%2F..%2Fusers`,
    `${TASK_ID}%2Fassign`,
    "..%2Fteams",
    `${TASK_ID}%3Fteamid%3D1`,
  ];

  it.each(badIds)("GET, PATCH and assign: 400 for id %s, without calling tasks", async (id) => {
    const { app, calls } = testApp();
    const base = `/api/tasks/${id}`;

    for (const res of [
      await send(app, { method: "get", path: base }),
      await send(app, { method: "patch", path: base, body: { title: "x" } }),
      await send(app, { method: "post", path: `${base}/assign`, body: { assigneeId: null } }),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
      expect(res.body.error.requestId).toBe(REQUEST_ID);
    }
    expect(calls).toHaveLength(0);
  });
});

describe("upstream task responses with extra or wrong fields", () => {
  it("never passes an internal field on in a task", async () => {
    const { app } = testApp({
      tasks: () => json(200, { ...TASK, internalNote: "secret internal detail" }),
    });
    const res = await send(app, { method: "get", path: `/api/tasks/${TASK_ID}` });

    expect(res.text).not.toContain("secret internal detail");
    if (res.status < 300) expect(res.body).toEqual(TASK);
    else expect(res.status).toBe(502);
  });

  it.each([
    ["an invalid status", { ...TASK, status: "WEIRD" }],
    ["a missing id", { ...TASK, id: undefined }],
    ["a non-uuid assigneeId", { ...TASK, assigneeId: "secret internal detail" }],
  ])("is 502 for a task with %s", async (_label, reply) => {
    const { app } = testApp({ tasks: () => json(200, reply) });
    const res = await send(app, { method: "get", path: `/api/tasks/${TASK_ID}` });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.text).not.toContain("secret internal detail");
  });

  it("is 502 for a list whose item has the wrong shape", async () => {
    const { app } = testApp({
      tasks: () => json(200, { items: [{ id: "secret internal detail" }] }),
    });
    const res = await send(app, { method: "get", path: `/api/tasks?teamId=${TEAM_ID}` });

    expect(res.status).toBe(502);
    expect(res.text).not.toContain("secret internal detail");
  });

  it("is 502 for a list that is a bare array", async () => {
    const { app } = testApp({ tasks: () => json(200, [TASK]) });
    const res = await send(app, { method: "get", path: `/api/tasks?teamId=${TEAM_ID}` });
    expect(res.status).toBe(502);
  });
});

describe("DELETE /api/tasks/:id", () => {
  const remove = { method: "delete" as const, path: `/api/tasks/${TASK_ID}` };
  const gone: Responder = () => new Response(null, { status: 204 });

  it("is 204 with no body, passing on the caller and the request ID", async () => {
    const { app, calls } = testApp({ tasks: gone });
    const res = await send(app, remove);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      service: "tasks",
      method: "DELETE",
      path: `/tasks/${TASK_ID}`,
      headers: { "x-user-id": USER.id, "x-request-id": REQUEST_ID },
    });
  });

  it("is 401 without a session, without calling tasks", async () => {
    const { app, calls } = testApp({ tasks: gone });
    const res = await send(app, remove, "");

    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("is 400 for a malformed id, without calling tasks", async () => {
    const { app, calls } = testApp({ tasks: gone });
    const res = await send(app, { method: "delete", path: "/api/tasks/7" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(calls).toHaveLength(0);
  });

  it("passes a 404 through, and turns a 500 into a 502 that leaks nothing", async () => {
    const answer = (status: number, code: string) =>
      testApp({
        tasks: () => json(status, { error: { code, message: "Made-up message", requestId: "x" } }),
      }).app;

    const missing = await send(answer(404, "NOT_FOUND"), remove);
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({ code: "NOT_FOUND", requestId: REQUEST_ID });

    const broken = await send(answer(500, "INTERNAL"), remove);
    expect(broken.status).toBe(502);
    expect(broken.text).not.toContain("Made-up message");
  });
});

describe("routes that do not exist", () => {
  it.each<[Method, string]>([
    ["delete", "/api/tasks"],
    ["patch", "/api/tasks"],
    ["post", `/api/tasks/${TASK_ID}`],
    ["get", `/api/tasks/${TASK_ID}/assign`],
    ["post", `/api/tasks/${TASK_ID}/status`],
    ["get", `/api/tasks/${TASK_ID}/comments`],
  ])("%s %s is 404 and calls nothing", async (method, path) => {
    const { app, calls } = testApp();
    const res = await send(app, { method, path });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(calls).toHaveLength(0);
  });
});
