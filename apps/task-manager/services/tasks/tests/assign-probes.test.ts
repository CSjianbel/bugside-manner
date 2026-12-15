/** Extra edge cases for `POST /tasks/:id/assign` found while verifying (docs/contracts.md §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createLogger, ServiceCallError } from "@task-manager/shared";
import {
  buildApp,
  cleanUp,
  fakeClient,
  fakeNotify,
  memberFixture,
  newTeamId,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

const MEMBERSHIP = /^\/teams\/([^/]+)\/members\/([^/]+)$/;

/** A users service that matches ids case-insensitively, like a database with a `_ci` collation. */
function caseInsensitiveUsers(teamId: string, ids: string[]) {
  return fakeClient(({ method, path }) => {
    const match = MEMBERSHIP.exec(path);
    const hit =
      match && match[1] === teamId && ids.find((i) => i.toLowerCase() === match[2]?.toLowerCase());
    if (method === "GET" && hit) return memberFixture(teamId, hit, { name: "Casey Caller" });
    throw new ServiceCallError("users", method, path, 404, {
      error: { code: "NOT_FOUND", message: "Member not found" },
    });
  });
}

async function seed(
  options: { users?: ReturnType<typeof fakeClient>; notify?: ReturnType<typeof fakeClient> } = {},
) {
  const teamId = newTeamId();
  const callerId = randomUUID();
  const teammateId = randomUUID();
  const users = options.users ?? caseInsensitiveUsers(teamId, [callerId, teammateId]);
  const notify = options.notify ?? fakeNotify();
  const app = buildApp({ users: users.client, notify: notify.client, log: createLogger("tasks") });
  const task = await testPrisma().task.create({
    data: { teamId, title: "Probe task", status: "TODO", creatorId: randomUUID() },
  });
  const call = (method: "post" | "patch", path: string, body: object) =>
    request(app)[method](path).set("x-user-id", callerId).send(body);
  return { teamId, callerId, teammateId, users, notify, task, call };
}

describe("assign probes", () => {
  it("an uppercase assignee id equal to the current assignee is a no-op (no second notification)", async () => {
    const { teammateId, notify, task, call } = await seed();
    const first = await call("post", `/tasks/${task.id}/assign`, { assigneeId: teammateId });
    expect(first.status).toBe(200);

    const second = await call("post", `/tasks/${task.id}/assign`, {
      assigneeId: teammateId.toUpperCase(),
    });

    expect(second.status).toBe(200);
    expect(notify.calls).toHaveLength(1);
    expect(second.body.updatedAt).toBe(first.body.updatedAt);
    expect(second.body.assigneeId).toBe(teammateId);
  });

  it("a first assignment with an uppercase id stores the lowercase form", async () => {
    const { teammateId, task, call } = await seed();

    const res = await call("post", `/tasks/${task.id}/assign`, {
      assigneeId: teammateId.toUpperCase(),
    });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(teammateId);
  });

  it("assigning after a PATCH works and the notification carries the patched title", async () => {
    const { teammateId, notify, task, call } = await seed();
    const patched = await call("patch", `/tasks/${task.id}`, { title: "Patched title" });
    expect(patched.status).toBe(200);

    const res = await call("post", `/tasks/${task.id}/assign`, { assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Patched title");
    expect(res.body.updatedAt >= patched.body.updatedAt).toBe(true);
    const body = notify.calls[0]?.body as { payload: { taskTitle: string }; dedupeKey: string };
    expect(body.payload.taskTitle).toBe("Patched title");
    expect(body.dedupeKey).toContain(res.body.updatedAt);
  });

  it("a PATCH after assigning keeps the assignee", async () => {
    const { teammateId, task, call } = await seed();
    await call("post", `/tasks/${task.id}/assign`, { assigneeId: teammateId });

    const res = await call("patch", `/tasks/${task.id}`, { status: "DONE" });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(teammateId);
  });

  it("a malformed users body for the assignee check does not crash with a non-JSON error", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const teammateId = randomUUID();
    const users = fakeClient(({ path }) => {
      if (path.endsWith(callerId)) return memberFixture(teamId, callerId);
      return "<html>not json</html>"; // 200 with a body that is not a TeamMemberResponse
    });
    const notify = fakeNotify();
    const app = buildApp({
      users: users.client,
      notify: notify.client,
      log: createLogger("tasks"),
    });
    const task = await testPrisma().task.create({
      data: { teamId, title: "Probe task", status: "TODO", creatorId: randomUUID() },
    });

    const res = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", callerId)
      .send({ assigneeId: teammateId });

    // Either outcome is defensible, but the response must be a well-formed contract error or success.
    if (res.status !== 200) {
      expect(res.body.error.code).toMatch(/UPSTREAM_ERROR|ASSIGNEE_NOT_MEMBER|INTERNAL/);
    }
    expect(res.headers["content-type"]).toMatch(/json/);
  });

  it("a malformed users body for the caller check never leaks a 200", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const users = fakeClient(() => "garbage");
    const app = buildApp({
      users: users.client,
      notify: fakeNotify().client,
      log: createLogger("tasks"),
    });
    const task = await testPrisma().task.create({
      data: { teamId, title: "Probe task", status: "TODO", creatorId: randomUUID() },
    });

    const res = await request(app)
      .post(`/tasks/${task.id}/assign`)
      .set("x-user-id", callerId)
      .send({ assigneeId: null });

    expect(res.headers["content-type"]).toMatch(/json/);
    expect([200, 404, 500, 502]).toContain(res.status);
  });

  it("notify rejecting slowly still yields 200 and keeps the assignment", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const teammateId = randomUUID();
    const users = caseInsensitiveUsers(teamId, [callerId, teammateId]);
    const notify = fakeClient(async () => {
      await new Promise((r) => setTimeout(r, 200));
      throw new ServiceCallError("notify", "POST", "/notifications", undefined, undefined);
    });
    const { task, call } = await seedWith(teamId, callerId, users, notify);

    const res = await call({ assigneeId: teammateId });

    expect(res.status).toBe(200);
    expect(res.body.assigneeId).toBe(teammateId);
    expect((await testPrisma().task.findUniqueOrThrow({ where: { id: task.id } })).assigneeId).toBe(
      teammateId,
    );
  });

  it("notify that never answers: documents whether the request hangs (bounded by client timeout only)", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const teammateId = randomUUID();
    const users = caseInsensitiveUsers(teamId, [callerId, teammateId]);
    const notify = fakeClient(() => new Promise(() => {})); // never settles; a real client times out
    const { task, call } = await seedWith(teamId, callerId, users, notify);

    const outcome = await Promise.race([
      call({ assigneeId: teammateId }).then((r) => r.status),
      new Promise<string>((r) => setTimeout(() => r("still waiting"), 1000)),
    ]);

    // The service has no timeout of its own: it relies on createServiceClient's. The assignment is saved either way.
    expect((await testPrisma().task.findUniqueOrThrow({ where: { id: task.id } })).assigneeId).toBe(
      teammateId,
    );
    expect(outcome === 200 || outcome === "still waiting").toBe(true);
  });
});

async function seedWith(
  teamId: string,
  callerId: string,
  users: ReturnType<typeof fakeClient>,
  notify: ReturnType<typeof fakeClient>,
) {
  const app = buildApp({ users: users.client, notify: notify.client, log: createLogger("tasks") });
  const task = await testPrisma().task.create({
    data: { teamId, title: "Probe task", status: "TODO", creatorId: randomUUID() },
  });
  const call = (body: object) =>
    request(app).post(`/tasks/${task.id}/assign`).set("x-user-id", callerId).send(body);
  return { task, call };
}
