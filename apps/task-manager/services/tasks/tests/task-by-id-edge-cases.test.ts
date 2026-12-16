/** Edge cases for `GET` and `PATCH /tasks/:id` (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { TaskResponse } from "@task-manager/shared";
import { cleanUp, setupTeam, testPrisma } from "./helpers.js";

afterAll(cleanUp);

function seed(teamId: string) {
  return testPrisma().task.create({
    data: {
      teamId,
      title: "Water the office fern",
      description: "Twice a week",
      creatorId: randomUUID(),
      updatedAt: new Date("2026-01-11T10:30:00.000Z"),
    },
  });
}

const row = (id: string) => testPrisma().task.findUniqueOrThrow({ where: { id } });

describe("/tasks/:id: ID letter case", () => {
  it("finds and updates a task by its upper-case ID, answering with the stored ID", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);
    const path = `/tasks/${task.id.toUpperCase()}`;

    const got = await request(app).get(path).set("x-user-id", callerId);
    const patched = await request(app)
      .patch(path)
      .set("x-user-id", callerId)
      .send({ status: "DONE" });

    expect([got.status, patched.status]).toEqual([200, 200]);
    expect([got.body.id, patched.body.id]).toEqual([task.id, task.id]);
    expect((await row(task.id)).status).toBe("DONE");
  });

  it("still hides the task from an upper-case outsider ID", async () => {
    const { app, teamId } = setupTeam();
    const task = await seed(teamId);

    const res = await request(app)
      .get(`/tasks/${task.id.toUpperCase()}`)
      .set("x-user-id", randomUUID().toUpperCase());

    expect(res.status).toBe(404);
  });
});

describe("PATCH /tasks/:id: bodies", () => {
  it("clears description and dueDate while changing status", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);

    const res = await request(app)
      .patch(`/tasks/${task.id}`)
      .set("x-user-id", callerId)
      .send({ description: null, dueDate: null, status: "IN_PROGRESS" });

    expect(res.status).toBe(200);
    expect(TaskResponse.parse(res.body)).toMatchObject({
      title: task.title,
      description: null,
      dueDate: null,
      status: "IN_PROGRESS",
    });
    expect(await row(task.id)).toMatchObject({ description: null, status: "IN_PROGRESS" });
  });

  it.each([undefined, "text/plain", "application/x-www-form-urlencoded"])(
    "returns 400 and writes nothing for a body with content type %s",
    async (type) => {
      const { app, teamId, callerId } = setupTeam();
      const task = await seed(teamId);
      const req = request(app).patch(`/tasks/${task.id}`).set("x-user-id", callerId);
      if (type) req.set("content-type", type);
      // `write` sends the bytes without Supertest adding a content type.
      req.write('{"title":"Unlabelled"}');

      const res = await req;

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
      expect(await row(task.id)).toEqual(task);
    },
  );

  it.each(["1000-01-01", "9999-12-31"])("round-trips the dueDate %s", async (dueDate) => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);

    const patched = await request(app)
      .patch(`/tasks/${task.id}`)
      .set("x-user-id", callerId)
      .send({ dueDate });
    const got = await request(app).get(`/tasks/${task.id}`).set("x-user-id", callerId);

    expect([patched.status, got.status]).toEqual([200, 200]);
    expect([patched.body.dueDate, got.body.dueDate]).toEqual([dueDate, dueDate]);
  });

  it("stores a 200-character emoji title and a 10,000-character non-ASCII description", async () => {
    const { app, teamId, callerId } = setupTeam();
    const task = await seed(teamId);
    const body = { title: "🌿".repeat(100), description: "é漢".repeat(5_000) };

    const res = await request(app).patch(`/tasks/${task.id}`).set("x-user-id", callerId).send(body);

    expect(res.status).toBe(200);
    expect(await row(task.id)).toMatchObject(body);
  });
});
