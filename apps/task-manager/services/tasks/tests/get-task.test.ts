/** `GET /tasks/:id` (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { ErrorResponse, TaskResponse, ValidationErrorDetails } from "@task-manager/shared";
import {
  brokenUsers,
  buildApp,
  cleanUp,
  fakeNotify,
  fakeUsers,
  memberFixture,
  membershipPath,
  newTeamId,
  setupTeam,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

/** Inserts a task directly, so these tests don't depend on `POST /tasks`. */
function seed(teamId: string, overrides: { creatorId?: string; assigneeId?: string } = {}) {
  return testPrisma().task.create({
    data: {
      teamId,
      title: "Repaint the bike shed",
      creatorId: randomUUID(),
      createdAt: new Date("2026-01-10T09:00:00.000Z"),
      updatedAt: new Date("2026-01-11T10:30:00.000Z"),
      ...overrides,
    },
  });
}

/** The error body without the per-request ID, so two responses can be compared. */
function withoutRequestId(body: unknown) {
  const { error } = ErrorResponse.parse(body);
  return { ...error, requestId: undefined };
}

describe("GET /tasks/:id: success", () => {
  it("returns 200 with the bare task in the contract's shape", async () => {
    const { app, teamId, callerId } = setupTeam();
    const creatorId = randomUUID();
    const assigneeId = randomUUID();
    const task = await testPrisma().task.create({
      data: {
        teamId,
        title: "Repaint the bike shed",
        description: "Use the green paint",
        status: "IN_PROGRESS",
        creatorId,
        assigneeId,
        dueDate: new Date("2027-03-05"),
        createdAt: new Date("2026-01-10T09:00:00.000Z"),
        updatedAt: new Date("2026-01-11T10:30:00.000Z"),
      },
    });

    const res = await request(app).get(`/tasks/${task.id}`).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(TaskResponse.shape).sort());
    expect(TaskResponse.parse(res.body)).toEqual({
      id: task.id,
      teamId,
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status: "IN_PROGRESS",
      creatorId,
      assigneeId,
      dueDate: "2027-03-05",
      createdAt: "2026-01-10T09:00:00.000Z",
      updatedAt: "2026-01-11T10:30:00.000Z",
    });
  });

  it("returns null for an empty description, dueDate and assignee", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);

    const res = await request(app).get(`/tasks/${task.id}`).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ description: null, dueDate: null, assigneeId: null });
  });

  it("checks the caller against the task's team, writes nothing and doesn't call notify", async () => {
    const { app, teamId, callerId, users, notify } = setupTeam();
    const task = await seed(teamId);

    await request(app).get(`/tasks/${task.id}`).set("x-user-id", callerId).expect(200);

    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
    expect(await testPrisma().task.findUnique({ where: { id: task.id } })).toEqual(task);
  });
});

describe("GET /tasks/:id: errors", () => {
  it.each(["not-a-uuid", "123", "00000000-0000-4000-8000-00000000000z"])(
    "returns 400 for id %s, without calling users",
    async (id) => {
      const { app, callerId, users } = setupTeam();

      const res = await request(app).get(`/tasks/${id}`).set("x-user-id", callerId);

      expect(res.status).toBe(400);
      const { error } = ErrorResponse.parse(res.body);
      expect(error.code).toBe("VALIDATION_FAILED");
      expect(ValidationErrorDetails.parse(error.details).fieldErrors.id?.length).toBeGreaterThan(0);
      expect(users.calls).toEqual([]);
    },
  );

  it.each([
    ["missing", undefined],
    ["not a UUID", "somebody"],
  ])("returns 401 when x-user-id is %s", async (_label, header) => {
    const { app, teamId, users } = setupTeam();
    const task = await seed(teamId);
    const req = request(app).get(`/tasks/${task.id}`);

    const res = await (header ? req.set("x-user-id", header) : req);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(users.calls).toEqual([]);
  });

  it("answers a non-member exactly like an unknown task: 404, never 403", async () => {
    const { app, teamId, users } = setupTeam();
    const task = await seed(teamId);
    const outsiderId = randomUUID();

    const hidden = await request(app).get(`/tasks/${task.id}`).set("x-user-id", outsiderId);
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, outsiderId) }]);
    const unknown = await request(app).get(`/tasks/${randomUUID()}`).set("x-user-id", outsiderId);

    expect(hidden.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(hidden.body.error.code).toBe("NOT_FOUND");
    expect(withoutRequestId(hidden.body)).toEqual(withoutRequestId(unknown.body));
    expect(hidden.text).not.toContain(teamId);
    expect(hidden.text).not.toContain("bike shed");
  });

  it("returns 404 to a member of a different team, whatever teamId the query claims", async () => {
    const { app, teamId: ownTeamId, callerId, users } = setupTeam();
    const otherTeamId = newTeamId();
    const task = await seed(otherTeamId);

    const res = await request(app)
      .get(`/tasks/${task.id}?teamId=${ownTeamId}`)
      .set("x-user-id", callerId);

    expect(res.status).toBe(404);
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(otherTeamId, callerId) }]);
  });

  it("gives creators and assignees no access once they aren't in the team", async () => {
    const teamId = newTeamId();
    const formerId = randomUUID();
    const task = await seed(teamId, { creatorId: formerId, assigneeId: formerId });
    const users = fakeUsers([memberFixture(teamId, randomUUID())]);
    const app = buildApp({ users: users.client, notify: fakeNotify().client });

    const res = await request(app).get(`/tasks/${task.id}`).set("x-user-id", formerId);

    expect(res.status).toBe(404);
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, formerId) }]);
  });

  it.each([500, 503, undefined])("returns 502 when users fails with status %s", async (status) => {
    const task = await seed(newTeamId());
    const app = buildApp({ users: brokenUsers(status).client });

    const res = await request(app).get(`/tasks/${task.id}`).set("x-user-id", randomUUID());

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.text).not.toContain("bike shed");
  });
});
