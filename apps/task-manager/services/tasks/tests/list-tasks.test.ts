/** `GET /tasks?teamId=&status=&assigneeId=` (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { TaskListResponse, ValidationErrorDetails, type TaskStatus } from "@task-manager/shared";
import {
  brokenUsers,
  buildApp,
  cleanUp,
  fakeUsers,
  memberFixture,
  membershipPath,
  newTeamId,
  setupTeam,
  testPrisma,
} from "./helpers.js";

afterAll(cleanUp);

type Seed = {
  id?: string;
  status?: TaskStatus;
  assigneeId?: string | null;
  createdAt?: string;
  title?: string;
  description?: string | null;
  dueDate?: Date | null;
};

/** Inserts a row directly, so list tests don't depend on `POST /tasks`. */
function seed(teamId: string, data: Seed = {}) {
  const createdAt = new Date(data.createdAt ?? "2026-04-01T10:00:00.000Z");
  return testPrisma().task.create({
    data: {
      title: "Seeded task",
      creatorId: randomUUID(),
      ...data,
      teamId,
      createdAt,
      updatedAt: createdAt,
    },
  });
}

const ids = (body: { items: { id: string }[] }) => body.items.map((t) => t.id);
const sortedIds = (rows: { id: string }[]) => rows.map((t) => t.id).sort();

describe("GET /tasks: success", () => {
  it("returns { items: [] } for a team with no tasks", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
  });

  it("returns each task in the TaskResponse shape", async () => {
    const { app, teamId, callerId } = setupTeam();
    const assigneeId = randomUUID();
    const row = await seed(teamId, {
      title: "Paint the fence",
      description: "White",
      status: "IN_PROGRESS",
      assigneeId,
      dueDate: new Date("2027-03-05"),
      createdAt: "2026-04-01T10:00:00.123Z",
    });

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    TaskListResponse.parse(res.body);
    expect(res.body).toEqual({
      items: [
        {
          id: row.id,
          teamId,
          title: "Paint the fence",
          description: "White",
          status: "IN_PROGRESS",
          creatorId: row.creatorId,
          assigneeId,
          dueDate: "2027-03-05",
          createdAt: "2026-04-01T10:00:00.123Z",
          updatedAt: "2026-04-01T10:00:00.123Z",
        },
      ],
    });
  });

  it("lists tasks made by other people in the team", async () => {
    const { app, teamId, callerId } = setupTeam();
    const row = await seed(teamId);

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([row.id]);
  });

  it("orders by createdAt ascending, not by insertion", async () => {
    const { app, teamId, callerId } = setupTeam();
    const third = await seed(teamId, { createdAt: "2026-04-03T00:00:00.000Z" });
    const first = await seed(teamId, { createdAt: "2026-04-01T00:00:00.000Z", status: "DONE" });
    const second = await seed(teamId, { createdAt: "2026-04-02T00:00:00.000Z" });

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([first.id, second.id, third.id]);
  });

  it("breaks createdAt ties by id ascending", async () => {
    const { app, teamId, callerId } = setupTeam();
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()].sort();
    const createdAt = "2026-04-01T00:00:00.000Z";
    // Statuses chosen so the (teamId, status) index order differs from id order.
    await seed(teamId, { id: c, createdAt, status: "TODO" });
    await seed(teamId, { id: b, createdAt, status: "IN_PROGRESS" });
    await seed(teamId, { id: a, createdAt, status: "DONE" });

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([a, b, c]);
  });

  it("never includes another team's tasks, even one the caller also belongs to", async () => {
    const teamId = newTeamId();
    const otherTeamId = newTeamId();
    const callerId = randomUUID();
    const users = fakeUsers([
      memberFixture(teamId, callerId),
      memberFixture(otherTeamId, callerId),
    ]);
    const app = buildApp({ users: users.client });
    const mine = await seed(teamId, { assigneeId: callerId });
    await seed(otherTeamId, { assigneeId: callerId });

    for (const extra of [{}, { status: "TODO" }, { assigneeId: callerId }]) {
      const res = await request(app)
        .get("/tasks")
        .query({ teamId, ...extra })
        .set("x-user-id", callerId);

      expect(res.status).toBe(200);
      expect(ids(res.body)).toEqual([mine.id]);
    }
  });

  it.each(["TODO", "IN_PROGRESS", "DONE"] as const)("filters by status %s", async (status) => {
    const { app, teamId, callerId } = setupTeam();
    const rows = {
      TODO: await seed(teamId, { status: "TODO" }),
      IN_PROGRESS: await seed(teamId, { status: "IN_PROGRESS" }),
      DONE: await seed(teamId, { status: "DONE" }),
    };

    const res = await request(app)
      .get("/tasks")
      .query({ teamId, status })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([rows[status].id]);
  });

  it("filters by assigneeId, leaving out unassigned tasks and other people's", async () => {
    const { app, teamId, callerId } = setupTeam();
    const assigneeId = randomUUID();
    const wanted = [await seed(teamId, { assigneeId }), await seed(teamId, { assigneeId })];
    await seed(teamId, { assigneeId: callerId });
    await seed(teamId, { assigneeId: null });

    const res = await request(app)
      .get("/tasks")
      .query({ teamId, assigneeId })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body).sort()).toEqual(sortedIds(wanted));
  });

  it("combines status and assigneeId", async () => {
    const { app, teamId, callerId } = setupTeam();
    const assigneeId = randomUUID();
    const wanted = await seed(teamId, { assigneeId, status: "DONE" });
    await seed(teamId, { assigneeId, status: "TODO" });
    await seed(teamId, { assigneeId: callerId, status: "DONE" });

    const res = await request(app)
      .get("/tasks")
      .query({ teamId, assigneeId, status: "DONE" })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([wanted.id]);
  });

  it("returns an empty list for an assignee with no tasks (including a non-member)", async () => {
    const { app, teamId, callerId } = setupTeam();
    await seed(teamId);

    const res = await request(app)
      .get("/tasks")
      .query({ teamId, assigneeId: randomUUID() })
      .set("x-user-id", callerId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
  });

  it("checks membership of the requested team for the caller, and doesn't call notify", async () => {
    const { app, teamId, callerId, users, notify } = setupTeam();

    await request(app)
      .get("/tasks")
      // The assignee filter must not be what gets membership-checked.
      .query({ teamId, assigneeId: randomUUID() })
      .set("x-user-id", callerId)
      .expect(200);

    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
  });
});

describe("GET /tasks: validation (400)", () => {
  const cases: [string, (teamId: string) => string, string][] = [
    ["teamId is missing", () => "", "teamId"],
    ["teamId is empty", () => "teamId=", "teamId"],
    ["teamId is not a UUID", () => "teamId=team-one", "teamId"],
    ["teamId is repeated", (t) => `teamId=${t}&teamId=${t}`, "teamId"],
    ["status is unknown", (t) => `teamId=${t}&status=BLOCKED`, "status"],
    ["status is lower case", (t) => `teamId=${t}&status=todo`, "status"],
    ["status is empty", (t) => `teamId=${t}&status=`, "status"],
    ["assigneeId is not a UUID", (t) => `teamId=${t}&assigneeId=me`, "assigneeId"],
    ["assigneeId is empty", (t) => `teamId=${t}&assigneeId=`, "assigneeId"],
  ];

  it.each(cases)("rejects a query where %s", async (_label, query, field) => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .get(`/tasks?${query(teamId)}`)
      .set("x-user-id", callerId);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    const details = ValidationErrorDetails.parse(res.body.error.details);
    expect(details.fieldErrors[field]?.length).toBeGreaterThan(0);
    expect(Object.keys(details.fieldErrors)).toEqual([field]);
  });
});

describe("GET /tasks: auth, membership and upstream failures", () => {
  it("returns 401 without x-user-id, without calling users", async () => {
    const { app, teamId, users } = setupTeam();
    await seed(teamId);

    const res = await request(app).get("/tasks").query({ teamId });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.body).not.toHaveProperty("items");
    expect(users.calls).toEqual([]);
  });

  it("returns 404 (not 403) to someone outside the team, without any tasks", async () => {
    const { app, teamId, users } = setupTeam();
    await seed(teamId, { title: "Private plans" });
    const outsiderId = randomUUID();

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", outsiderId);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.body).not.toHaveProperty("items");
    expect(JSON.stringify(res.body)).not.toContain("Private plans");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, outsiderId) }]);
  });

  it("returns 404 to an outsider who filters by their own assigneeId", async () => {
    const { app, teamId, users } = setupTeam();
    const outsiderId = randomUUID();
    await seed(teamId, { assigneeId: outsiderId });

    const res = await request(app)
      .get("/tasks")
      .query({ teamId, assigneeId: outsiderId })
      .set("x-user-id", outsiderId);

    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty("items");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, outsiderId) }]);
  });

  it("returns 404 for a team that doesn't exist", async () => {
    const { app, callerId } = setupTeam();

    const res = await request(app)
      .get("/tasks")
      .query({ teamId: randomUUID() })
      .set("x-user-id", callerId);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    // Distinguishes "team hidden" from "route not built".
    expect(res.body.error.message).not.toMatch(/no route/i);
  });

  it.each([500, 503, undefined])("returns 502 when users fails with status %s", async (status) => {
    const teamId = newTeamId();
    await seed(teamId);
    const users = brokenUsers(status);
    const app = buildApp({ users: users.client });

    const res = await request(app).get("/tasks").query({ teamId }).set("x-user-id", randomUUID());

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("UPSTREAM_ERROR");
    expect(res.body).not.toHaveProperty("items");
    expect(users.calls).toHaveLength(1);
  });
});
