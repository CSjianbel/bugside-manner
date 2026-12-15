/** `POST /tasks/:id/assign` (docs/contracts.md §1, §4 "Assign flow" and §5 CreateNotificationBody). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  createLogger,
  createServiceClient,
  CreateNotificationBody,
  ErrorResponse,
  ServiceCallError,
  taskAssignedDedupeKey,
  TaskResponse,
  ValidationErrorDetails,
} from "@task-manager/shared";
import {
  buildApp,
  cleanUp,
  fakeClient,
  fakeNotify,
  fakeUsers,
  memberFixture,
  membershipPath,
  newTeamId,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

const SEEDED_AT = new Date("2026-01-11T10:30:00.000Z");
const CALLER_NAME = "Casey Caller";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const row = (id: string) => testPrisma().task.findUniqueOrThrow({ where: { id } });

/** The error body without the per-request ID, so two responses can be compared. */
function withoutRequestId(body: unknown) {
  const { error } = ErrorResponse.parse(body);
  return { ...error, requestId: undefined };
}

type Options = {
  /** Current assignee of the seeded task. */
  assigneeId?: string | null;
  /** Replaces the default users service (which knows the caller and `assigneeId`). */
  users?: ReturnType<typeof fakeClient>;
  notify?: ReturnType<typeof fakeClient>;
};

/**
 * A team with a caller (named CALLER_NAME) and a teammate, a seeded IN_PROGRESS
 * task dated in the past, fakes that record calls, and a spied log.
 */
async function setup(options: Options = {}) {
  const teamId = newTeamId();
  const callerId = randomUUID();
  const teammateId = randomUUID();
  const otherTeammateId = randomUUID();
  const foreignId = randomUUID();
  const users =
    options.users ??
    fakeUsers([
      memberFixture(teamId, callerId, { name: CALLER_NAME }),
      memberFixture(teamId, teammateId, { name: "Taylor Teammate" }),
      memberFixture(teamId, otherTeammateId, { name: "Jules Other" }),
      memberFixture(randomUUID(), foreignId, { name: "Fran Foreign" }),
    ]);
  const notify = options.notify ?? fakeNotify();
  const log = createLogger("tasks");
  const info = vi.spyOn(log, "info");
  const error = vi.spyOn(log, "error");
  const app = buildApp({ users: users.client, notify: notify.client, log });
  const task = await testPrisma().task.create({
    data: {
      teamId,
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status: "IN_PROGRESS",
      creatorId: randomUUID(),
      assigneeId: options.assigneeId === undefined ? null : options.assigneeId,
      dueDate: new Date("2027-03-05"),
      createdAt: new Date("2026-01-10T09:00:00.000Z"),
      updatedAt: SEEDED_AT,
    },
  });
  const assign = (body: unknown, id: string = task.id) =>
    request(app)
      .post(`/tasks/${id}/assign`)
      .set("x-user-id", callerId)
      .send(body as object);
  const logged = (spy: typeof info, message: string) =>
    (spy.mock.calls as unknown[][]).filter(([, m]) => m === message).map(([fields]) => fields);
  return {
    app,
    teamId,
    callerId,
    teammateId,
    otherTeammateId,
    foreignId,
    users,
    notify,
    task,
    assign,
    infoLogs: (message: string) => logged(info, message),
    errorCalls: () => error.mock.calls as unknown[][],
  };
}

describe("POST /tasks/:id/assign: success", () => {
  it("returns 200 with the task, the new assignee and an advanced updatedAt", async () => {
    const { teamId, teammateId, task, assign } = await setup();

    const res = await assign({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(TaskResponse.shape).sort());
    const body = TaskResponse.parse(res.body);
    expect(body.assigneeId).toBe(teammateId);
    expect(body.id).toBe(task.id);
    expect(body.teamId).toBe(teamId);
    expect(new Date(body.updatedAt).getTime()).toBeGreaterThan(SEEDED_AT.getTime());
    const saved = await row(task.id);
    expect(saved.assigneeId).toBe(teammateId);
    expect(saved.updatedAt.toISOString()).toBe(body.updatedAt);
  });

  it("changes only assigneeId (and updatedAt)", async () => {
    const { task, teammateId, assign } = await setup();

    const res = await assign({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status: "IN_PROGRESS",
      creatorId: task.creatorId,
      dueDate: "2027-03-05",
      createdAt: "2026-01-10T09:00:00.000Z",
    });
    const saved = await row(task.id);
    expect(saved.title).toBe(task.title);
    expect(saved.status).toBe("IN_PROGRESS");
    expect(saved.creatorId).toBe(task.creatorId);
  });

  it("reassigns from one member to another", async () => {
    const { task, teammateId, otherTeammateId, assign } = await setup({ assigneeId: null });
    await assign({ assigneeId: teammateId });

    const res = await assign({ assigneeId: otherTeammateId });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(otherTeammateId);
    expect((await row(task.id)).assigneeId).toBe(otherTeammateId);
  });

  it("ignores unknown keys in the body, including a different teamId", async () => {
    const { teamId, teammateId, users, task, assign } = await setup();
    const elsewhere = randomUUID();

    const res = await assign({
      assigneeId: teammateId,
      teamId: elsewhere,
      title: "Hacked",
      status: "DONE",
    });

    expect(res.status).toBe(200);
    const saved = await row(task.id);
    expect(saved.title).toBe("Repaint the bike shed");
    expect(saved.status).toBe("IN_PROGRESS");
    expect(saved.teamId).toBe(teamId);
    expect(users.calls.map((c) => c.path)).not.toContain(membershipPath(elsewhere, teammateId));
  });

  it("logs `task assigned` with taskId and assigneeId", async () => {
    const { task, teammateId, assign, infoLogs } = await setup();

    await assign({ assigneeId: teammateId });

    expect(infoLogs("task assigned")).toEqual([
      expect.objectContaining({ taskId: task.id, assigneeId: teammateId }),
    ]);
  });
});

describe("POST /tasks/:id/assign: membership checks", () => {
  it("checks the caller, then the assignee, both against the task's team (2 users calls)", async () => {
    const { teamId, callerId, teammateId, users, assign } = await setup();

    const res = await assign({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(users.calls).toEqual([
      { method: "GET", path: membershipPath(teamId, callerId) },
      { method: "GET", path: membershipPath(teamId, teammateId) },
    ]);
  });

  it("returns 422 ASSIGNEE_NOT_MEMBER for a user who isn't in the team; nothing saved, no notify", async () => {
    const { task, users, notify, assign } = await setup();
    const stranger = randomUUID();

    const res = await assign({ assigneeId: stranger });

    expect(res.status).toBe(422);
    const { error } = ErrorResponse.parse(res.body);
    expect(error.code).toBe("ASSIGNEE_NOT_MEMBER");
    expect(error.requestId).toBe(res.headers["x-request-id"]);
    expect(users.calls).toHaveLength(2);
    expect(notify.calls).toEqual([]);
    const saved = await row(task.id);
    expect(saved.assigneeId).toBeNull();
    expect(saved.updatedAt.toISOString()).toBe(SEEDED_AT.toISOString());
  });

  it("returns 422 for a user who is a member of a different team only", async () => {
    const { task, foreignId, notify, assign } = await setup();

    const res = await assign({ assigneeId: foreignId });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("ASSIGNEE_NOT_MEMBER");
    expect(notify.calls).toEqual([]);
    expect((await row(task.id)).assigneeId).toBeNull();
  });

  it("returns 422 and keeps the old assignee when reassigning to a non-member", async () => {
    const { task, teammateId, assign, notify } = await setup();
    await assign({ assigneeId: teammateId });
    notify.calls.length = 0;

    const res = await assign({ assigneeId: randomUUID() });

    expect(res.status).toBe(422);
    expect((await row(task.id)).assigneeId).toBe(teammateId);
    expect(notify.calls).toEqual([]);
  });

  it("answers an unknown task and a non-member caller with identical 404s", async () => {
    const { app, task, teammateId, users } = await setup();
    const outsider = randomUUID();

    const unknown = await request(app)
      .post(`/tasks/${randomUUID()}/assign`)
      .set("x-user-id", outsider)
      .send({ assigneeId: teammateId });
    const notMember = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", outsider)
      .send({ assigneeId: teammateId });

    expect(unknown.status).toBe(404);
    expect(notMember.status).toBe(404);
    expect(withoutRequestId(notMember.body)).toEqual(withoutRequestId(unknown.body));
    expect(withoutRequestId(notMember.body).code).toBe("NOT_FOUND");
    expect(users.calls.every((c) => !c.path.endsWith(`/${teammateId}`))).toBe(true);
    expect((await row(task.id)).assigneeId).toBeNull();
  });

  it("returns 404 for an unknown task without calling users or notify", async () => {
    const { users, notify, teammateId, assign } = await setup();

    const res = await assign({ assigneeId: teammateId }, randomUUID());

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(users.calls).toEqual([]);
    expect(notify.calls).toEqual([]);
  });

  it("never lets a non-member assign someone to the task", async () => {
    const { app, task, teammateId, notify } = await setup();

    await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", randomUUID())
      .send({ assigneeId: teammateId });

    expect(notify.calls).toEqual([]);
    expect((await row(task.id)).assigneeId).toBeNull();
  });
});

describe("POST /tasks/:id/assign: validation and auth", () => {
  it.each([["not-a-uuid"], ["123"], ["%20"]])("returns 400 for task id %s", async (id) => {
    const { users, teammateId, assign } = await setup();

    const res = await assign({ assigneeId: teammateId }, id);

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(ValidationErrorDetails.parse(error.details).fieldErrors.id?.length).toBeGreaterThan(0);
    expect(users.calls).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["assigneeId is missing", {}],
    ["assigneeId is undefined", { assigneeId: undefined }],
    ["assigneeId is not a UUID", { assigneeId: "taylor" }],
    ["assigneeId is empty", { assigneeId: "" }],
    ["assigneeId is a number", { assigneeId: 42 }],
    ["assigneeId is an object", { assigneeId: {} }],
    ["assigneeId is a boolean", { assigneeId: false }],
    ["body is an empty object with only unknown keys", { userId: randomUUID() }],
  ])("returns 400 when %s", async (_label, body) => {
    const { users, notify, task, assign } = await setup();

    const res = await assign(body);

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(
      ValidationErrorDetails.parse(error.details).fieldErrors.assigneeId?.length,
    ).toBeGreaterThan(0);
    expect(users.calls).toEqual([]);
    expect(notify.calls).toEqual([]);
    expect((await row(task.id)).assigneeId).toBeNull();
  });

  it("returns 400 when there is no body at all", async () => {
    const { app, callerId, task } = await setup();

    const res = await request(app).post(`/tasks/${task.id}/assign`).set("x-user-id", callerId);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("returns 400 INVALID_JSON for a body that isn't JSON", async () => {
    const { app, callerId, task } = await setup();

    const res = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", callerId)
      .set("content-type", "application/json")
      .send("{not json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it.each([
    ["missing", undefined],
    ["not a UUID", "somebody"],
  ])("returns 401 when x-user-id is %s", async (_label, header) => {
    const { app, task, teammateId, users, notify } = await setup();
    const req = request(app).post(`/tasks/${task.id}/assign`);

    const res = await (header ? req.set("x-user-id", header) : req).send({
      assigneeId: teammateId,
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(users.calls).toEqual([]);
    expect(notify.calls).toEqual([]);
    expect((await row(task.id)).assigneeId).toBeNull();
  });
});

describe("POST /tasks/:id/assign: users service failures", () => {
  const failures: [string, number | undefined][] = [
    ["500", 500],
    ["503", 503],
    ["a timeout or network error", undefined],
  ];

  it.each(failures)(
    "returns 502 when the caller check gets %s; nothing saved, no notify",
    async (_l, status) => {
      const broken = fakeClient(({ method, path }) => {
        throw new ServiceCallError("users", method, path, status, undefined);
      });
      const { task, teammateId, notify, assign } = await setup({ users: broken });

      const res = await assign({ assigneeId: teammateId });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("UPSTREAM_ERROR");
      expect(notify.calls).toEqual([]);
      expect((await row(task.id)).assigneeId).toBeNull();
    },
  );

  it.each(failures)(
    "returns 502 when the assignee check gets %s; nothing saved, no notify",
    async (_l, status) => {
      const teamId = newTeamId();
      const callerId = randomUUID();
      const assigneeId = randomUUID();
      const caller = memberFixture(teamId, callerId, { name: CALLER_NAME });
      const users = fakeClient(({ method, path }) => {
        if (path === membershipPath(teamId, callerId)) return caller;
        throw new ServiceCallError("users", method, path, status, undefined);
      });
      // setup() makes its own team, so build the task by hand in this team.
      const notify = fakeNotify();
      const app = buildApp({ users: users.client, notify: notify.client });
      const task = await testPrisma().task.create({
        data: { teamId, title: "Mow the lawn", creatorId: callerId, updatedAt: SEEDED_AT },
      });

      const res = await request(app)
        .post(`/tasks/${task.id}/assign`)
        .set("x-user-id", callerId)
        .send({ assigneeId });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("UPSTREAM_ERROR");
      expect(notify.calls).toEqual([]);
      const saved = await row(task.id);
      expect(saved.assigneeId).toBeNull();
      expect(saved.updatedAt.toISOString()).toBe(SEEDED_AT.toISOString());
    },
  );
});

describe("POST /tasks/:id/assign: notification", () => {
  it("posts exactly one TASK_ASSIGNED notification with the contract's body", async () => {
    const { teamId, callerId, teammateId, task, notify, assign } = await setup();

    const res = await assign({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(notify.calls).toHaveLength(1);
    const call = notify.calls[0];
    expect(call?.method).toBe("POST");
    expect(call?.path).toBe("/notifications");
    expect(call?.body).toEqual({
      type: "TASK_ASSIGNED",
      userId: teammateId,
      payload: {
        taskId: task.id,
        teamId,
        taskTitle: "Repaint the bike shed",
        assignedById: callerId,
        assignedByName: CALLER_NAME,
      },
      dedupeKey: taskAssignedDedupeKey(task.id, teammateId, res.body.updatedAt),
    });
    expect(CreateNotificationBody.safeParse(call?.body).success).toBe(true);
  });

  it("uses the saved row's updatedAt in the dedupe key", async () => {
    const { task, teammateId, notify, assign } = await setup();

    await assign({ assigneeId: teammateId });

    const saved = await row(task.id);
    expect((notify.calls[0]?.body as { dedupeKey: string }).dedupeKey).toBe(
      taskAssignedDedupeKey(task.id, teammateId, saved.updatedAt.toISOString()),
    );
  });

  it("takes assignedByName from the caller's membership response, with no extra users call", async () => {
    const { users, teammateId, notify, assign } = await setup();

    await assign({ assigneeId: teammateId });

    expect(users.calls).toHaveLength(2);
    expect(
      (notify.calls[0]?.body as { payload: { assignedByName: string } }).payload.assignedByName,
    ).toBe(CALLER_NAME);
  });

  it("snapshots the title at assignment time", async () => {
    const { task, teammateId, otherTeammateId, notify, assign } = await setup();
    await testPrisma().task.update({ where: { id: task.id }, data: { title: "Renamed shed job" } });

    await assign({ assigneeId: teammateId });
    await assign({ assigneeId: otherTeammateId });

    const titles = notify.calls.map(
      (c) => (c.body as { payload: { taskTitle: string } }).payload.taskTitle,
    );
    expect(titles).toEqual(["Renamed shed job", "Renamed shed job"]);
  });

  it("gives a different dedupe key to every assignment, even A to B to A", async () => {
    const { task, teammateId, otherTeammateId, notify, assign } = await setup();

    await assign({ assigneeId: teammateId });
    await sleep(15);
    await assign({ assigneeId: otherTeammateId });
    await sleep(15);
    await assign({ assigneeId: teammateId });

    const keys = notify.calls.map((c) => (c.body as { dedupeKey: string }).dedupeKey);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
    expect(keys[0]).toContain(`task-assigned:${task.id}:${teammateId}:`);
    expect(keys[2]).toContain(`task-assigned:${task.id}:${teammateId}:`);
    expect((notify.calls[1]?.body as { userId: string }).userId).toBe(otherTeammateId);
  });

  it("creates no notification when assigning to yourself, but saves the assignment", async () => {
    const { task, callerId, notify, assign } = await setup();

    const res = await assign({ assigneeId: callerId });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(callerId);
    expect((await row(task.id)).assigneeId).toBe(callerId);
    expect(notify.calls).toEqual([]);
  });

  it("creates at most one notification for two concurrent identical assigns", async () => {
    const { task, teammateId, notify, assign } = await setup();

    const [a, b] = await Promise.all([
      assign({ assigneeId: teammateId }),
      assign({ assigneeId: teammateId }),
    ]);

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.assigneeId).toBe(teammateId);
    expect(b.body.assigneeId).toBe(teammateId);
    expect(notify.calls).toHaveLength(1);
    expect((await row(task.id)).assigneeId).toBe(teammateId);
  });

  it("creates at most one notification across many concurrent identical assigns", async () => {
    const { teammateId, notify, assign } = await setup();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => assign({ assigneeId: teammateId })),
    );

    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(notify.calls).toHaveLength(1);
  });
});

describe("POST /tasks/:id/assign: notify failures are not errors", () => {
  const failures: [string, () => never][] = [
    [
      "5xx",
      () => {
        throw new ServiceCallError("notify", "POST", "/notifications", 500, undefined);
      },
    ],
    [
      "503",
      () => {
        throw new ServiceCallError("notify", "POST", "/notifications", 503, undefined);
      },
    ],
    [
      "network error or timeout",
      () => {
        throw new ServiceCallError("notify", "POST", "/notifications", undefined, undefined);
      },
    ],
  ];

  it.each(failures)(
    "still returns 200 and keeps the assignment when notify fails with %s",
    async (_l, fail) => {
      const notify = fakeClient(fail);
      const { task, teammateId, assign, errorCalls } = await setup({ notify });

      const res = await assign({ assigneeId: teammateId });

      expect(res.status).toBe(200);
      expect(TaskResponse.parse(res.body).assigneeId).toBe(teammateId);
      expect((await row(task.id)).assigneeId).toBe(teammateId);
      expect(notify.calls).toHaveLength(1);
      expect(errorCalls()).toEqual(
        expect.arrayContaining([
          expect.arrayContaining([
            expect.objectContaining({ taskId: task.id, assigneeId: teammateId }),
          ]),
        ]),
      );
    },
  );

  it("does not log an error when notify succeeds", async () => {
    const { teammateId, assign, errorCalls } = await setup();

    await assign({ assigneeId: teammateId });

    expect(errorCalls()).toEqual([]);
  });
});

describe("POST /tasks/:id/assign: no-ops", () => {
  it("re-assigning to the current assignee returns 200 with no write, no assignee check, no notify", async () => {
    const teammateId = randomUUID();
    const { teamId, callerId, task, users, notify, assign, infoLogs } = await setup({
      assigneeId: teammateId,
    });

    const res = await assign({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    const body = TaskResponse.parse(res.body);
    expect(body.assigneeId).toBe(teammateId);
    expect(body.updatedAt).toBe(SEEDED_AT.toISOString());
    expect((await row(task.id)).updatedAt.toISOString()).toBe(SEEDED_AT.toISOString());
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
    expect(infoLogs("task assigned")).toEqual([]);
  });

  it("assigning an already unassigned task to null is a 200 no-op", async () => {
    const { task, users, notify, assign } = await setup({ assigneeId: null });

    const res = await assign({ assigneeId: null });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBeNull();
    expect(res.body.updatedAt).toBe(SEEDED_AT.toISOString());
    expect((await row(task.id)).updatedAt.toISOString()).toBe(SEEDED_AT.toISOString());
    expect(users.calls).toHaveLength(1);
    expect(notify.calls).toEqual([]);
  });

  it("repeating the same assign twice notifies once and leaves updatedAt from the first", async () => {
    const { teammateId, notify, assign } = await setup();

    const first = await assign({ assigneeId: teammateId });
    const second = await assign({ assigneeId: teammateId });

    expect(second.status).toBe(200);
    expect(second.body.updatedAt).toBe(first.body.updatedAt);
    expect(notify.calls).toHaveLength(1);
  });
});

describe("POST /tasks/:id/assign: unassign", () => {
  it("returns 200 with assigneeId null, no assignee check and no notify", async () => {
    const teammateId = randomUUID();
    const { teamId, callerId, task, users, notify, assign } = await setup({
      assigneeId: teammateId,
    });

    const res = await assign({ assigneeId: null });

    expect(res.status).toBe(200);
    const body = TaskResponse.parse(res.body);
    expect(body.assigneeId).toBeNull();
    expect(new Date(body.updatedAt).getTime()).toBeGreaterThan(SEEDED_AT.getTime());
    const saved = await row(task.id);
    expect(saved.assigneeId).toBeNull();
    expect(saved.title).toBe("Repaint the bike shed");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
  });

  it("a later assignment after unassigning notifies again with a new key", async () => {
    const { teammateId, notify, assign } = await setup();
    await assign({ assigneeId: teammateId });
    await sleep(15);
    await assign({ assigneeId: null });
    await sleep(15);

    await assign({ assigneeId: teammateId });

    const keys = notify.calls.map((c) => (c.body as { dedupeKey: string }).dedupeKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe("POST /tasks/:id/assign: forwarding", () => {
  it("forwards the request ID and caller ID to users and notify", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const assigneeId = randomUUID();
    const sent: { url: string; method: string; headers: Headers; body?: string }[] = [];
    const fetchFake: typeof fetch = async (input, init) => {
      const url = String(input);
      sent.push({
        url,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if (url.startsWith("http://notify.test")) return Response.json({}, { status: 201 });
      const userId = url.split("/").pop() ?? "";
      return Response.json(memberFixture(teamId, userId, { name: CALLER_NAME }));
    };
    const users = createServiceClient({
      service: "users",
      baseUrl: "http://users.test",
      fetch: fetchFake,
    });
    const notify = createServiceClient({
      service: "notify",
      baseUrl: "http://notify.test",
      fetch: fetchFake,
    });
    const app = buildApp({ users, notify });
    const task = await testPrisma().task.create({
      data: { teamId, title: "Trace me", creatorId: callerId },
    });

    const res = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", callerId)
      .set("x-request-id", "trace-assign-0001")
      .send({ assigneeId });

    expect(res.status).toBe(200);
    expect(sent.map((s) => s.url)).toEqual([
      `http://users.test${membershipPath(teamId, callerId)}`,
      `http://users.test${membershipPath(teamId, assigneeId)}`,
      "http://notify.test/notifications",
    ]);
    for (const s of sent) {
      expect(s.headers.get("x-request-id")).toBe("trace-assign-0001");
      expect(s.headers.get("x-user-id")).toBe(callerId);
    }
    expect(sent[2]?.method).toBe("POST");
    expect(CreateNotificationBody.safeParse(JSON.parse(sent[2]?.body ?? "null")).success).toBe(
      true,
    );
  });
});
