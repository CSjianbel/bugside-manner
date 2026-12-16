/** Uppercase UUIDs on every id path are treated as their lowercase form (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import {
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

/** A strict users fake: only lowercase paths match, so an uppercase path would 404. */
async function seed() {
  const teamId = newTeamId();
  const callerId = randomUUID();
  const mateId = randomUUID();
  const users = fakeUsers([
    memberFixture(teamId, callerId, { name: "Casey Caller" }),
    memberFixture(teamId, mateId),
  ]);
  const notify = fakeNotify();
  const app = buildApp({ users: users.client, notify: notify.client });
  const task = await testPrisma().task.create({
    data: { teamId, title: "Upper task", status: "TODO", creatorId: callerId, assigneeId: mateId },
  });
  return { app, teamId, callerId, mateId, users, notify, task };
}

describe("uppercase ids", () => {
  it("POST /tasks stores an uppercase teamId in lowercase", async () => {
    const { app, teamId, callerId, users } = await seed();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId: teamId.toUpperCase(), title: "Made upper" });

    expect(res.status).toBe(201);
    expect(res.body.teamId).toBe(teamId);
    const row = await testPrisma().task.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.teamId).toBe(teamId);
    expect(users.calls[0]?.path).toBe(membershipPath(teamId, callerId));
  });

  it("GET /tasks finds rows with an uppercase teamId filter", async () => {
    const { app, teamId, callerId, task } = await seed();

    const res = await request(app)
      .get("/tasks")
      .query({ teamId: teamId.toUpperCase() })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body.items.map((t: { id: string }) => t.id)).toEqual([task.id]);
  });

  it("GET /tasks finds rows with an uppercase assigneeId filter", async () => {
    const { app, teamId, callerId, mateId, task } = await seed();
    await testPrisma().task.create({
      data: { teamId, title: "Other", creatorId: callerId, assigneeId: callerId },
    });

    const res = await request(app)
      .get("/tasks")
      .query({ teamId: teamId.toUpperCase(), assigneeId: mateId.toUpperCase() })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body.items.map((t: { id: string }) => t.id)).toEqual([task.id]);
  });

  it("GET /tasks/:id works with an uppercase id", async () => {
    const { app, callerId, task } = await seed();

    const res = await request(app)
      .get(`/tasks/${task.id.toUpperCase()}`)
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(task.id);
  });

  it("PATCH /tasks/:id works with an uppercase id", async () => {
    const { app, callerId, task } = await seed();

    const res = await request(app)
      .patch(`/tasks/${task.id.toUpperCase()}`)
      .set("x-user-id", callerId)
      .send({ title: "Renamed" });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(task.id);
    expect(res.body.title).toBe("Renamed");
  });

  it("POST /tasks/:id/assign works with an uppercase task id", async () => {
    const { app, callerId, teamId, task, users } = await seed();

    const res = await request(app)
      .post(`/tasks/${task.id.toUpperCase()}/assign`)
      .set("x-user-id", callerId)
      .send({ assigneeId: callerId });

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(task.id);
    expect(res.body.assigneeId).toBe(callerId);
    expect(users.calls.map((c) => c.path)).toContain(membershipPath(teamId, callerId));
  });

  it("an uppercase x-user-id self-assigning with an uppercase assigneeId saves, skips notify, uses lowercase paths", async () => {
    const { app, callerId, teamId, task, users, notify } = await seed();

    const res = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", callerId.toUpperCase())
      .send({ assigneeId: callerId.toUpperCase() });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(callerId);
    const row = await testPrisma().task.findUniqueOrThrow({ where: { id: task.id } });
    expect(row.assigneeId).toBe(callerId);
    expect(notify.calls).toHaveLength(0);
    for (const call of users.calls) {
      expect(call.path).toBe(call.path.toLowerCase());
    }
    expect(users.calls.map((c) => c.path)).toContain(membershipPath(teamId, callerId));
  });
});
