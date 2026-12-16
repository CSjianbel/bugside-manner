/** `PATCH /tasks/:id` (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  createLogger,
  ErrorResponse,
  TaskResponse,
  TaskStatus,
  ValidationErrorDetails,
} from "@task-manager/shared";
import {
  brokenUsers,
  buildApp,
  cleanUp,
  fakeNotify,
  fakeUsers,
  memberFixture,
  membershipPath,
  newTeamId,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

const SEEDED_AT = new Date("2026-01-11T10:30:00.000Z");

/** A task with every field set, dated in the past, so any change is visible. */
function seed(teamId: string, status: TaskStatus = "TODO") {
  return testPrisma().task.create({
    data: {
      teamId,
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status,
      creatorId: randomUUID(),
      assigneeId: randomUUID(),
      dueDate: new Date("2027-03-05"),
      createdAt: new Date("2026-01-10T09:00:00.000Z"),
      updatedAt: SEEDED_AT,
    },
  });
}

const row = (id: string) => testPrisma().task.findUniqueOrThrow({ where: { id } });

/** A team, a member of it who didn't create the task, a task, the fakes and a spied log. */
async function setup(status: TaskStatus = "TODO") {
  const teamId = newTeamId();
  const callerId = randomUUID();
  const users = fakeUsers([memberFixture(teamId, callerId)]);
  const notify = fakeNotify();
  const log = createLogger("tasks");
  const info = vi.spyOn(log, "info");
  const app = buildApp({ users: users.client, notify: notify.client, log });
  const task = await seed(teamId, status);
  const patch = (body: object) =>
    request(app).patch(`/tasks/${task.id}`).set("x-user-id", callerId).send(body);
  /** The fields passed with each `task status changed` log line. */
  const statusLogs = () =>
    (info.mock.calls as unknown[][])
      .filter(([, message]) => message === "task status changed")
      .map(([fields]) => fields);
  return { app, teamId, callerId, users, notify, task, patch, statusLogs };
}

describe("PATCH /tasks/:id: success", () => {
  it("returns 200 with the whole updated task, after checking the task's team", async () => {
    const { teamId, callerId, users, notify, task, patch } = await setup();

    const res = await patch({ title: "Repaint the gate" });

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(TaskResponse.shape).sort());
    const body = TaskResponse.parse(res.body);
    expect(body).toEqual({
      id: task.id,
      teamId,
      title: "Repaint the gate",
      description: "Use the green paint",
      status: "TODO",
      creatorId: task.creatorId,
      assigneeId: task.assigneeId,
      dueDate: "2027-03-05",
      createdAt: task.createdAt.toISOString(),
      updatedAt: body.updatedAt,
    });
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
  });

  const changes: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ["a new title", { title: "Sand the gate" }, { title: "Sand the gate" }],
    ["a title to trim", { title: "  Sand the gate \n" }, { title: "Sand the gate" }],
    ["a 200-character title", { title: ` ${"t".repeat(200)} ` }, { title: "t".repeat(200) }],
    ["a new description", { description: "  Blue instead  " }, { description: "Blue instead" }],
    [
      "a 10,000-character description",
      { description: "d".repeat(10_000) },
      { description: "d".repeat(10_000) },
    ],
    ["description null", { description: null }, { description: null }],
    ['description ""', { description: "" }, { description: null }],
    ["a whitespace description", { description: "   " }, { description: null }],
    ["a new dueDate", { dueDate: "2028-02-29" }, { dueDate: new Date("2028-02-29") }],
    ["a dueDate in the past", { dueDate: "2020-01-01" }, { dueDate: new Date("2020-01-01") }],
    ["dueDate null", { dueDate: null }, { dueDate: null }],
  ];

  it.each(changes)("applies %s and changes nothing else", async (_label, body, stored) => {
    const { task, patch, notify, statusLogs } = await setup();

    const res = await patch(body);

    expect(res.status).toBe(200);
    const after = await row(task.id);
    expect(after).toEqual({ ...task, ...stored, updatedAt: after.updatedAt });
    expect(after.updatedAt.getTime()).toBeGreaterThan(SEEDED_AT.getTime());
    expect(res.body.updatedAt).toBe(after.updatedAt.toISOString());
    expect(res.body.title).toBe(after.title);
    expect(res.body.description).toBe(after.description);
    expect(res.body.dueDate).toBe(after.dueDate?.toISOString().slice(0, 10) ?? null);
    expect(statusLogs()).toEqual([]);
    expect(notify.calls).toEqual([]);
  });

  it("applies several fields at once", async () => {
    const { task, patch } = await setup();

    const res = await patch({
      title: "Everything",
      description: null,
      status: "DONE",
      dueDate: null,
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: "Everything",
      description: null,
      status: "DONE",
      dueDate: null,
      assigneeId: task.assigneeId,
      creatorId: task.creatorId,
    });
  });

  const transitions = TaskStatus.options.flatMap((from) =>
    TaskStatus.options.filter((to) => to !== from).map((to) => [from, to] as const),
  );

  it.each(transitions)("moves %s to %s and logs the change once", async (from, to) => {
    const { task, patch, notify, statusLogs } = await setup(from);

    const res = await patch({ status: to });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe(to);
    const after = await row(task.id);
    expect(after).toEqual({ ...task, status: to, updatedAt: after.updatedAt });
    expect(after.updatedAt.getTime()).toBeGreaterThan(SEEDED_AT.getTime());
    expect(statusLogs()).toEqual([expect.objectContaining({ taskId: task.id, from, to })]);
    expect(notify.calls).toEqual([]);
  });

  it.each(TaskStatus.options)("doesn't log a status change from %s to itself", async (status) => {
    const { patch, statusLogs } = await setup(status);

    const res = await patch({ status, title: "Same status" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status, title: "Same status" });
    expect(statusLogs()).toEqual([]);
  });

  it("advances updatedAt again on a second change", async () => {
    const { patch } = await setup();

    const first = await patch({ title: "One" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await patch({ title: "Two" });

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(Date.parse(second.body.updatedAt)).toBeGreaterThan(Date.parse(first.body.updatedAt));
  });

  it("leaves other tasks in the team alone", async () => {
    const { teamId, patch } = await setup();
    const other = await seed(teamId);

    await patch({ title: "Only this one", status: "DONE" }).expect(200);

    expect(await row(other.id)).toEqual(other);
  });
});

describe("PATCH /tasks/:id: validation (400)", () => {
  const forbidden: [string, Record<string, unknown>][] = [
    ["assigneeId", { assigneeId: randomUUID() }],
    ["assigneeId null", { assigneeId: null }],
    ["teamId", { teamId: randomUUID() }],
    ["creatorId", { creatorId: randomUUID() }],
    ["id", { id: randomUUID() }],
    ["createdAt", { createdAt: "2020-01-01T00:00:00.000Z" }],
    ["updatedAt", { updatedAt: "2020-01-01T00:00:00.000Z" }],
    ["an unknown key", { colour: "green" }],
  ];

  it.each(forbidden)("rejects %s, alone or beside valid fields", async (_label, extra) => {
    const { task, patch, statusLogs } = await setup();

    for (const body of [extra, { title: "Sneaky", status: "DONE", ...extra }]) {
      const res = await patch(body);

      expect(res.status).toBe(400);
      expect(ErrorResponse.parse(res.body).error.code).toBe("VALIDATION_FAILED");
    }
    expect(await row(task.id)).toEqual(task);
    expect(statusLogs()).toEqual([]);
  });

  const invalid: [string, Record<string, unknown>, string][] = [
    ["an empty title", { title: "" }, "title"],
    ["a whitespace title", { title: "   " }, "title"],
    ["a 201-character title", { title: "x".repeat(201) }, "title"],
    ["a null title", { title: null }, "title"],
    ["a numeric title", { title: 42 }, "title"],
    ["a 10,001-character description", { description: "d".repeat(10_001) }, "description"],
    ["a numeric description", { description: 7 }, "description"],
    ["an unknown status", { status: "BLOCKED" }, "status"],
    ["a lower-case status", { status: "done" }, "status"],
    ["a null status", { status: null }, "status"],
    ["a dueDate that doesn't exist", { dueDate: "2026-02-30" }, "dueDate"],
    ["an empty dueDate", { dueDate: "" }, "dueDate"],
    ["a timestamp dueDate", { dueDate: "2027-03-05T10:00:00.000Z" }, "dueDate"],
  ];

  it.each(invalid)("rejects %s", async (_label, override, field) => {
    const { task, patch } = await setup();

    // A valid field beside the bad one must not be saved either.
    const res = await patch(
      field === "title" ? { status: "DONE", ...override } : { title: "Valid", ...override },
    );

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.requestId).toBe(res.headers["x-request-id"]);
    const details = ValidationErrorDetails.parse(error.details);
    expect(Object.keys(details.fieldErrors)).toEqual([field]);
    expect(await row(task.id)).toEqual(task);
  });

  it.each([
    ["{}", "{}"],
    ["absent", undefined],
    ["an array", "[]"],
  ])("rejects a body that is %s", async (_label, raw) => {
    const { app, callerId, task } = await setup();
    const req = request(app).patch(`/tasks/${task.id}`).set("x-user-id", callerId);

    const res = await (raw === undefined ? req : req.type("json").send(raw));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    const details = ValidationErrorDetails.parse(res.body.error.details);
    expect(details.formErrors.length + Object.keys(details.fieldErrors).length).toBeGreaterThan(0);
    expect(await row(task.id)).toEqual(task);
  });

  it("returns 400 INVALID_JSON for a body that isn't JSON", async () => {
    const { app, callerId, task } = await setup();

    const res = await request(app)
      .patch(`/tasks/${task.id}`)
      .set("x-user-id", callerId)
      .type("json")
      .send('{"title": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(await row(task.id)).toEqual(task);
  });

  it("returns 400 for a non-UUID id, without calling users", async () => {
    const { app, callerId, users } = await setup();

    const res = await request(app)
      .patch("/tasks/not-a-uuid")
      .set("x-user-id", callerId)
      .send({ title: "Nope" });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    const details = ValidationErrorDetails.parse(res.body.error.details);
    expect(details.fieldErrors.id?.length).toBeGreaterThan(0);
    expect(users.calls).toEqual([]);
  });
});

describe("PATCH /tasks/:id: auth, membership and upstream failures", () => {
  it("returns 401 without x-user-id, without calling users or writing", async () => {
    const { app, users, task } = await setup();

    const res = await request(app).patch(`/tasks/${task.id}`).send({ title: "Anonymous" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(users.calls).toEqual([]);
    expect(await row(task.id)).toEqual(task);
  });

  it("answers a non-member exactly like an unknown task: 404, never 403, no write", async () => {
    const { app, teamId, users, task, statusLogs } = await setup();
    const outsiderId = randomUUID();
    const send = (id: string) =>
      request(app)
        .patch(`/tasks/${id}`)
        .set("x-user-id", outsiderId)
        .send({ title: "Hijacked", status: "DONE" });

    const hidden = await send(task.id);
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, outsiderId) }]);
    const unknown = await send(randomUUID());

    expect(hidden.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(hidden.body.error.code).toBe("NOT_FOUND");
    expect({ ...hidden.body.error, requestId: undefined }).toEqual({
      ...unknown.body.error,
      requestId: undefined,
    });
    expect(await row(task.id)).toEqual(task);
    expect(statusLogs()).toEqual([]);
  });

  it("returns 404 to a member of a different team", async () => {
    const { app, callerId, users } = await setup();
    const otherTeamId = newTeamId();
    const task = await seed(otherTeamId);

    const res = await request(app)
      .patch(`/tasks/${task.id}`)
      .set("x-user-id", callerId)
      .send({ title: "Wrong team" });

    expect(res.status).toBe(404);
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(otherTeamId, callerId) }]);
    expect(await row(task.id)).toEqual(task);
  });

  it.each([500, 503, undefined])(
    "returns 502 and writes nothing when users fails with status %s",
    async (status) => {
      const task = await seed(newTeamId());
      const log = createLogger("tasks");
      const info = vi.spyOn(log, "info");
      const app = buildApp({ users: brokenUsers(status).client, log });

      const res = await request(app)
        .patch(`/tasks/${task.id}`)
        .set("x-user-id", randomUUID())
        .send({ status: "DONE" });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("UPSTREAM_ERROR");
      expect(await row(task.id)).toEqual(task);
      expect(info).not.toHaveBeenCalledWith(expect.anything(), "task status changed");
    },
  );
});
