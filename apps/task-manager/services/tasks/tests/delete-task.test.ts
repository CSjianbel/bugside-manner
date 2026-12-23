/** `DELETE /tasks/:id`, and what a deleted task looks like afterwards (docs/contracts.md §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { ErrorResponse } from "@task-manager/shared";
import {
  brokenUsers,
  buildApp,
  cleanUp,
  fakeClient,
  memberFixture,
  membershipPath,
  setupTeam,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

type App = ReturnType<typeof buildApp>;

/** Inserted directly, with old timestamps, so any change to them shows. */
function seed(teamId: string) {
  return testPrisma().task.create({
    data: {
      teamId,
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status: "IN_PROGRESS",
      creatorId: randomUUID(),
      assigneeId: randomUUID(),
      dueDate: new Date("2027-03-05"),
      createdAt: new Date("2026-01-10T09:00:00.000Z"),
      updatedAt: new Date("2026-01-11T10:30:00.000Z"),
    },
  });
}

const row = (id: string) => testPrisma().task.findUniqueOrThrow({ where: { id } });

const del = (app: App, taskId: string, callerId: string) =>
  request(app).delete(`/tasks/${taskId}`).set("x-user-id", callerId);

/** Every way to reach one task. */
const USES: [string, (app: App, taskId: string, callerId: string) => request.Test][] = [
  ["reading", (app, id, caller) => request(app).get(`/tasks/${id}`).set("x-user-id", caller)],
  [
    "editing",
    (app, id, caller) =>
      request(app).patch(`/tasks/${id}`).set("x-user-id", caller).send({ title: "Back again" }),
  ],
  [
    "assigning",
    (app, id, caller) =>
      request(app)
        .post(`/tasks/${id}/assign`)
        .set("x-user-id", caller)
        .send({ assigneeId: caller }),
  ],
  [
    "unassigning",
    (app, id, caller) =>
      request(app).post(`/tasks/${id}/assign`).set("x-user-id", caller).send({ assigneeId: null }),
  ],
  ["deleting", del],
];

/** The error without the per-request ID, so two responses can be compared. */
function errorOf(res: request.Response) {
  const { error } = ErrorResponse.parse(res.body);
  return { status: res.status, ...error, requestId: undefined };
}

describe("DELETE /tasks/:id", () => {
  it("lets a member who neither created it nor has it delete it: 204, no body", async () => {
    const { app, teamId, callerId, users, notify } = setupTeam();
    const task = await seed(teamId);

    const res = await del(app, task.id, callerId);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
  });

  it("keeps the row, adding only who deleted it and when", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);
    const neighbour = await seed(teamId);
    const before = Date.now();

    await del(app, task.id, callerId).expect(204);

    const saved = await row(task.id);
    expect(saved).toEqual({ ...task, deletedAt: expect.any(Date), deletedById: callerId });
    expect(saved.deletedAt?.getTime()).toBeGreaterThanOrEqual(before);
    expect(saved.deletedAt?.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await row(neighbour.id)).toEqual(neighbour);
  });
});

describe("a deleted task", () => {
  it("is gone from every list, while its neighbour stays", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);
    const neighbour = await seed(teamId);
    await del(app, task.id, callerId).expect(204);

    for (const filter of ["", "&status=IN_PROGRESS", `&assigneeId=${task.assigneeId}`]) {
      const res = await request(app)
        .get(`/tasks?teamId=${teamId}${filter}`)
        .set("x-user-id", callerId);
      const ids = res.body.items.map((item: { id: string }) => item.id);
      expect(ids).toEqual(filter.startsWith("&assigneeId") ? [] : [neighbour.id]);
    }
  });

  it.each(USES)("answers %s exactly like an unknown task", async (_label, use) => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);
    await del(app, task.id, callerId).expect(204);
    const deleted = await row(task.id);

    const res = await use(app, task.id, callerId);

    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual(errorOf(await use(app, randomUUID(), callerId)));
    expect(await row(task.id)).toEqual(deleted);
  });

  // Someone else's delete lands after this request has loaded the task.
  it.each(USES.filter(([label]) => label !== "reading"))(
    "answers 404 when it is deleted halfway through %s, and stays as it was",
    async (_label, use) => {
      const { app, teamId, callerId } = setupTeam();
      const task = await seed(teamId);
      const otherId = randomUUID();
      const slowUsers = fakeClient(async () => {
        await testPrisma().task.updateMany({
          where: { id: task.id, deletedAt: null },
          data: { deletedAt: new Date(), deletedById: otherId, updatedAt: task.updatedAt },
        });
        return memberFixture(teamId, callerId);
      });

      const res = await use(buildApp({ users: slowUsers.client }), task.id, callerId);

      expect(res.status).toBe(404);
      expect(await row(task.id)).toEqual({
        ...task,
        deletedAt: expect.any(Date),
        deletedById: otherId,
      });
      await use(app, task.id, callerId).expect(404);
    },
  );
});

describe("DELETE /tasks/:id: refusals", () => {
  it("answers a non-member exactly like an unknown task, and deletes nothing", async () => {
    const { app, teamId } = setupTeam();
    const task = await seed(teamId);
    const outsiderId = randomUUID();

    const res = await del(app, task.id, outsiderId);

    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual(errorOf(await del(app, randomUUID(), outsiderId)));
    expect(await row(task.id)).toEqual(task);
  });

  it("returns 400 for a malformed id and 401 without a caller", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);

    expect((await del(app, "not-a-uuid", callerId)).status).toBe(400);
    expect((await request(app).delete(`/tasks/${task.id}`)).status).toBe(401);
    expect(await row(task.id)).toEqual(task);
  });

  it("returns 502 and deletes nothing when membership can't be checked", async () => {
    const { teamId, callerId } = setupTeam();
    const task = await seed(teamId);

    const res = await del(buildApp({ users: brokenUsers(503).client }), task.id, callerId);

    expect(res.status).toBe(502);
    expect(await row(task.id)).toEqual(task);
  });
});
