/**
 * The record every change to a task leaves (docs/plan.md §3). No API shows it, so
 * the changes go through the API and the record is read from the table.
 */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { TaskResponse } from "@task-manager/shared";
import {
  buildApp,
  cleanUp,
  fakeUsers,
  memberFixture,
  newTeamId,
  setupTeam,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

/** A task's entries, oldest first. */
const historyOf = (taskId: string) =>
  testPrisma().taskHistory.findMany({ where: { taskId }, orderBy: { id: "asc" } });

const row = (id: string) => testPrisma().task.findUniqueOrThrow({ where: { id } });

/** Inserted directly, with old timestamps and no history, so only the change under test shows. */
const seed = (teamId: string, assigneeId: string | null = null) =>
  testPrisma().task.create({
    data: {
      teamId,
      title: "Repaint the bike shed",
      description: "Use the green paint",
      status: "TODO",
      creatorId: randomUUID(),
      assigneeId,
      dueDate: new Date("2027-03-05"),
      createdAt: new Date("2026-01-10T09:00:00.000Z"),
      updatedAt: new Date("2026-01-11T10:30:00.000Z"),
    },
  });

/** A team, and a way for its member to send requests with a known request ID. */
function setup(
  team: Pick<ReturnType<typeof setupTeam>, "app" | "teamId" | "callerId"> = setupTeam(),
) {
  const send = (
    method: "post" | "patch" | "delete",
    path: string,
    body?: object,
    requestId = `test-${randomUUID()}`,
  ) => {
    const agent = request(team.app);
    return agent[method](path)
      .set("x-user-id", team.callerId)
      .set("x-request-id", requestId)
      .send(body);
  };
  return { ...team, send };
}

describe("task history", () => {
  it("records a new task: the fields it started with, who, when and under which request", async () => {
    const { send, teamId, callerId } = setup();
    const before = Date.now();

    const res = await send(
      "post",
      "/tasks",
      { teamId, title: "Repaint the bike shed", dueDate: "2027-03-05" },
      "create-request-1",
    ).expect(201);

    const entries = await historyOf(res.body.id);
    expect(entries).toEqual([
      {
        id: expect.anything(),
        taskId: res.body.id,
        action: "CREATED",
        actorId: callerId,
        requestId: "create-request-1",
        createdAt: expect.any(Date),
        changes: {
          teamId: { from: null, to: teamId },
          title: { from: null, to: "Repaint the bike shed" },
          status: { from: null, to: "TODO" },
          creatorId: { from: null, to: callerId },
          dueDate: { from: null, to: "2027-03-05" },
        },
      },
    ]);
    // A minute of slack, because the database's clock may set the time.
    expect(Math.abs(entries[0]!.createdAt.getTime() - before)).toBeLessThan(60_000);
  });

  it("records an edit: the changed fields only, before and after", async () => {
    const { send, teamId, callerId } = setup();
    const task = await seed(teamId);

    await send(
      "patch",
      `/tasks/${task.id}`,
      // The title is sent, but it is the one the task already has.
      { title: task.title, description: null, dueDate: "2027-04-01" },
      "edit-request-1",
    ).expect(200);

    expect(await historyOf(task.id)).toEqual([
      {
        id: expect.anything(),
        taskId: task.id,
        action: "UPDATED",
        actorId: callerId,
        requestId: "edit-request-1",
        createdAt: expect.any(Date),
        changes: {
          description: { from: "Use the green paint", to: null },
          dueDate: { from: "2027-03-05", to: "2027-04-01" },
        },
      },
    ]);
  });

  it("records a status change, an assign, an unassign and a delete, one entry each", async () => {
    const { send, teamId, callerId } = setup();
    const { id } = await seed(teamId);

    await send("patch", `/tasks/${id}`, { status: "DONE" }, "request-status").expect(200);
    await send("post", `/tasks/${id}/assign`, { assigneeId: callerId }, "request-assign").expect(
      200,
    );
    await send("post", `/tasks/${id}/assign`, { assigneeId: null }, "request-unassign").expect(200);
    await send("delete", `/tasks/${id}`, undefined, "request-delete").expect(204);

    const deletedAt = (await row(id)).deletedAt?.toISOString();
    const entries = await historyOf(id);
    expect(entries.every((entry) => entry.actorId === callerId)).toBe(true);
    expect(entries.map(({ action, requestId, changes }) => [action, requestId, changes])).toEqual([
      ["UPDATED", "request-status", { status: { from: "TODO", to: "DONE" } }],
      ["UPDATED", "request-assign", { assigneeId: { from: null, to: callerId } }],
      ["UPDATED", "request-unassign", { assigneeId: { from: callerId, to: null } }],
      [
        "DELETED",
        "request-delete",
        { deletedAt: { from: null, to: deletedAt }, deletedById: { from: null, to: callerId } },
      ],
    ]);
  });

  // Half of an emoji, as a careless cut leaves it. MySQL's JSON type refuses one.
  it("records text with a broken character the way the task stores it", async () => {
    const { send, teamId } = setup();
    const task = await seed(teamId);
    const broken = { title: "Paint \ud83d", description: "Green \udca9 paint" };

    await send("patch", `/tasks/${task.id}`, broken).expect(200);
    await send("patch", `/tasks/${task.id}`, broken).expect(200); // changes nothing

    expect(await row(task.id)).toMatchObject({
      title: "Paint \ufffd",
      description: "Green \ufffd paint",
    });
    expect((await historyOf(task.id)).map((entry) => entry.changes)).toEqual([
      {
        title: { from: "Repaint the bike shed", to: "Paint \ufffd" },
        description: { from: "Use the green paint", to: "Green \ufffd paint" },
      },
    ]);
  });

  it("stays out of every response", async () => {
    const { send, teamId } = setup();
    const created = await send("post", "/tasks", { teamId, title: "Oil the gate" }).expect(201);
    const edited = await send("patch", `/tasks/${created.body.id}`, { status: "DONE" }).expect(200);

    const fields = Object.keys(TaskResponse.shape).sort();
    expect(Object.keys(created.body).sort()).toEqual(fields);
    expect(Object.keys(edited.body).sort()).toEqual(fields);
  });
});

describe("a request that changes nothing", () => {
  it.each([
    [
      "an edit to the values it already has",
      "patch",
      "",
      {
        title: "Repaint the bike shed",
        description: "Use the green paint",
        status: "TODO",
        dueDate: "2027-03-05",
      },
    ],
    ["unassigning an unassigned task", "post", "/assign", { assigneeId: null }],
  ] as const)("writes nothing: %s", async (_label, method, path, body) => {
    const { send, teamId } = setup();
    const task = await seed(teamId);

    const res = await send(method, `/tasks/${task.id}${path}`, body).expect(200);

    expect(res.body.updatedAt).toBe(task.updatedAt.toISOString());
    expect(await row(task.id)).toEqual(task);
    expect(await historyOf(task.id)).toEqual([]);
  });

  it("writes nothing when it is refused", async () => {
    const { send, teamId } = setup();
    const task = await seed(teamId);
    const hidden = await seed(newTeamId());

    await send("patch", `/tasks/${task.id}`, { title: "" }).expect(400);
    await send("post", `/tasks/${task.id}/assign`, { assigneeId: randomUUID() }).expect(422);
    await send("patch", `/tasks/${hidden.id}`, { title: "Mine now" }).expect(404);
    await send("delete", `/tasks/${hidden.id}`).expect(404);

    expect(await historyOf(task.id)).toEqual([]);
    expect(await historyOf(hidden.id)).toEqual([]);
  });
});

describe("a change and its entry", () => {
  // The database refuses the entry, after the task itself has been written.
  it("are saved together or not at all", async () => {
    const { send, teamId, callerId } = setup();
    const task = await seed(teamId);

    await testPrisma().$executeRaw`RENAME TABLE TaskHistory TO TaskHistory_away`;
    try {
      await send("post", "/tasks", { teamId, title: "Never saved" }).expect(500);
      await send("patch", `/tasks/${task.id}`, { status: "DONE" }).expect(500);
      await send("post", `/tasks/${task.id}/assign`, { assigneeId: callerId }).expect(500);
      await send("delete", `/tasks/${task.id}`).expect(500);
    } finally {
      await testPrisma().$executeRaw`RENAME TABLE TaskHistory_away TO TaskHistory`;
    }

    expect(await testPrisma().task.findMany({ where: { teamId } })).toEqual([task]);
  });
});

describe("changes at the same moment", () => {
  it("each start from the value the one before left", async () => {
    const { send, teamId } = setup();
    const task = await seed(teamId);
    const titles = Array.from({ length: 8 }, (_, i) => `Title ${i}`);

    const responses = await Promise.all(
      titles.map((title) => send("patch", `/tasks/${task.id}`, { title })),
    );

    expect(responses.map((res) => res.status)).toEqual(titles.map(() => 200));
    const steps = (await historyOf(task.id)).map(
      ({ changes }) => (changes as { title: { from: string; to: string } }).title,
    );
    expect(steps.map((step) => step.to).sort()).toEqual(titles);
    expect(steps.map((step) => step.from)).toEqual([
      task.title,
      ...steps.slice(0, -1).map((step) => step.to),
    ]);
    expect((await row(task.id)).title).toBe(steps.at(-1)?.to);
  });

  it("leave one entry when they are the same change", async () => {
    const teamId = newTeamId();
    const [first, second] = [randomUUID(), randomUUID()];
    const users = fakeUsers([memberFixture(teamId, first), memberFixture(teamId, second)]);
    const app = buildApp({ users: users.client });
    const task = await seed(teamId);
    const both = (use: (send: ReturnType<typeof setup>["send"]) => request.Test) =>
      Promise.all([first, second].map((callerId) => use(setup({ app, teamId, callerId }).send)));

    await both((send) => send("post", `/tasks/${task.id}/assign`, { assigneeId: first }));
    const deletes = await both((send) => send("delete", `/tasks/${task.id}`));

    expect(deletes.map((res) => res.status).sort()).toEqual([204, 404]);
    const entries = await historyOf(task.id);
    expect(entries.map((entry) => entry.action)).toEqual(["UPDATED", "DELETED"]);
    expect(entries[1]?.actorId).toBe((await row(task.id)).deletedById);
  });
});

it("keeps a task that has history from being removed from the database", async () => {
  const { send, teamId } = setup();
  const { body: task } = await send("post", "/tasks", { teamId, title: "Oil the gate" });

  await expect(testPrisma().task.delete({ where: { id: task.id } })).rejects.toMatchObject({
    code: "P2003",
  });

  expect(await historyOf(task.id)).toHaveLength(1);
});
