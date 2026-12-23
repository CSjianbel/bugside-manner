import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createTask, createTeam, register, type Person } from "./api.js";
import { readLogs, sleep } from "./helpers.js";

async function notificationsFor(person: Person) {
  const res = await person.browser.get("/api/notifications");
  expect(res.status).toBe(200);
  return res.body;
}

describe("teams, tasks and notifications", () => {
  let owner: Person;
  let member: Person;
  let outsider: Person;
  let teamId: string;

  beforeAll(async () => {
    owner = await register("Ada Fixture");
    member = await register("Bo Sample");
    outsider = await register("Cy Example");
    teamId = await createTeam(owner, member);
  });

  it("lists the team and both members for each of them", async () => {
    for (const person of [owner, member]) {
      const teams = await person.browser.get("/api/teams");
      expect(teams.body.items.map((t: { id: string }) => t.id)).toContain(teamId);

      const members = await person.browser.get(`/api/teams/${teamId}/members`);
      expect(members.body.items.map((m: { userId: string }) => m.userId)).toEqual([
        owner.id,
        member.id,
      ]);
    }
  });

  it("assigning a task notifies the member, who can mark it read", async () => {
    const taskId = await createTask(owner, teamId, "Draft the launch brief");

    const assigned = await owner.browser.post(`/api/tasks/${taskId}/assign`, {
      assigneeId: member.id,
    });
    expect(assigned.status).toBe(200);
    expect(assigned.body.assigneeId).toBe(member.id);

    const inbox = await notificationsFor(member);
    expect(inbox.unreadCount).toBe(1);
    expect(inbox.items).toEqual([
      expect.objectContaining({
        userId: member.id,
        type: "TASK_ASSIGNED",
        readAt: null,
        payload: {
          taskId,
          teamId,
          taskTitle: "Draft the launch brief",
          assignedById: owner.id,
          assignedByName: owner.name,
        },
      }),
    ]);
    expect((await notificationsFor(owner)).items).toEqual([]);

    const readPath = `/api/notifications/${inbox.items[0].id}/read`;
    expect((await owner.browser.post(readPath)).status).toBe(404);
    expect((await outsider.browser.post(readPath)).status).toBe(404);

    const read = await member.browser.post(readPath);
    expect(read.status).toBe(200);
    expect(read.body.readAt).not.toBeNull();
    expect((await member.browser.post(readPath)).body.readAt).toBe(read.body.readAt);
    expect((await notificationsFor(member)).unreadCount).toBe(0);

    const unread = await member.browser.get("/api/notifications?unread=true");
    expect(unread.body.items).toEqual([]);
  });

  it("assigning the same person again sends nothing new", async () => {
    const taskId = await createTask(owner, teamId, "Book the venue");
    const before = (await notificationsFor(member)).items.length;

    for (let i = 0; i < 2; i++) {
      await owner.browser.post(`/api/tasks/${taskId}/assign`, { assigneeId: member.id });
    }

    expect((await notificationsFor(member)).items).toHaveLength(before + 1);
  });

  it("lets a member update a task, and both see the change", async () => {
    const taskId = await createTask(owner, teamId, "File the invoices");

    const patched = await member.browser.patch(`/api/tasks/${taskId}`, {
      status: "DONE",
      description: "All of them",
      dueDate: "2027-01-15",
    });
    expect(patched.status).toBe(200);

    const seen = await owner.browser.get(`/api/tasks/${taskId}`);
    expect(seen.body).toMatchObject({
      status: "DONE",
      description: "All of them",
      dueDate: "2027-01-15",
    });
    const done = await owner.browser.get(`/api/tasks?teamId=${teamId}&status=DONE`);
    expect(done.body.items.map((t: { id: string }) => t.id)).toEqual([taskId]);
  });

  it("deleting a task removes it for everyone, but keeps the notification about it", async () => {
    const taskId = await createTask(owner, teamId, "Cancel the marquee");
    await owner.browser.post(`/api/tasks/${taskId}/assign`, { assigneeId: member.id });

    const deleted = await member.browser.delete(`/api/tasks/${taskId}`);
    expect(deleted.status).toBe(204);
    expect(deleted.body).toBeUndefined();

    for (const { browser } of [owner, member]) {
      const list = await browser.get(`/api/tasks?teamId=${teamId}`);
      expect(list.body.items.map((t: { id: string }) => t.id)).not.toContain(taskId);
      const attempts = [
        await browser.get(`/api/tasks/${taskId}`),
        await browser.patch(`/api/tasks/${taskId}`, { status: "DONE" }),
        await browser.post(`/api/tasks/${taskId}/assign`, { assigneeId: owner.id }),
        await browser.delete(`/api/tasks/${taskId}`),
      ];
      expect(attempts.map((res) => res.status)).toEqual([404, 404, 404, 404]);
    }
    const about = (await notificationsFor(member)).items.map(
      (n: { payload: { taskId: string } }) => n.payload.taskId,
    );
    expect(about).toContain(taskId);
  });

  it("hides the team and its tasks from a non-member", async () => {
    const taskId = await createTask(owner, teamId, "Private plans");
    const { browser } = outsider;

    const attempts = [
      await browser.get(`/api/tasks?teamId=${teamId}`),
      await browser.get(`/api/tasks/${taskId}`),
      await browser.patch(`/api/tasks/${taskId}`, { title: "Taken over" }),
      await browser.delete(`/api/tasks/${taskId}`),
      await browser.post(`/api/tasks/${taskId}/assign`, { assigneeId: outsider.id }),
      await browser.post("/api/tasks", { teamId, title: "Sneaked in" }),
      await browser.get(`/api/teams/${teamId}/members`),
      await browser.post(`/api/teams/${teamId}/members`, { email: outsider.email }),
    ];

    for (const res of attempts) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
    expect((await owner.browser.get(`/api/tasks/${taskId}`)).body).toMatchObject({
      title: "Private plans",
      assigneeId: null,
    });
  });

  it("refuses to assign a non-member, and only the owner adds members", async () => {
    const taskId = await createTask(owner, teamId, "Send the invites");

    for (const assigneeId of [outsider.id, randomUUID()]) {
      const res = await owner.browser.post(`/api/tasks/${taskId}/assign`, { assigneeId });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("ASSIGNEE_NOT_MEMBER");
    }
    expect((await notificationsFor(outsider)).items).toEqual([]);

    const added = await member.browser.post(`/api/teams/${teamId}/members`, {
      email: outsider.email,
    });
    expect(added.status).toBe(403);
  });

  it("puts one request ID in the gateway, tasks, users and notify logs", async () => {
    const taskId = await createTask(owner, teamId, "Trace me");
    const requestId = `e2e-${randomUUID()}`;

    const res = await owner.browser.post(
      `/api/tasks/${taskId}/assign`,
      { assigneeId: member.id },
      { "x-request-id": requestId },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe(requestId);

    const services = ["gateway", "tasks", "users", "notify"];
    let seen = new Set<string>();
    for (let attempt = 0; attempt < 10 && seen.size < services.length; attempt++) {
      const lines = await readLogs(services, "2m");
      seen = new Set(lines.filter((l) => l.requestId === requestId).map((l) => String(l.service)));
      if (seen.size < services.length) await sleep(500);
    }
    expect([...seen].sort()).toEqual([...services].sort());
  });
});
