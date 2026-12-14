/** `POST /tasks` (docs/contracts.md §1 and §4). */
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  createLogger,
  createServiceClient,
  ErrorResponse,
  TaskResponse,
  ValidationErrorDetails,
} from "@task-manager/shared";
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

const rowsFor = (teamId: string) => testPrisma().task.findMany({ where: { teamId } });
const countBy = (creatorId: string) => testPrisma().task.count({ where: { creatorId } });

describe("POST /tasks: success", () => {
  it("returns 201 with a new TODO, unassigned task created by the caller", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Water the office ferns" });

    expect(res.status).toBe(201);
    // Returned bare, with exactly the contract's fields.
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(TaskResponse.shape).sort());
    const task = TaskResponse.parse(res.body);
    expect(task).toMatchObject({
      teamId,
      title: "Water the office ferns",
      description: null,
      status: "TODO",
      assigneeId: null,
      creatorId: callerId,
      dueDate: null,
    });
  });

  it("saves the task it returns", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Label the cables", description: "Server cupboard" });

    expect(res.status).toBe(201);
    const rows = await rowsFor(teamId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: res.body.id,
      title: "Label the cables",
      description: "Server cupboard",
      status: "TODO",
      assigneeId: null,
      creatorId: callerId,
    });
    expect(res.body.createdAt).toBe(rows[0]?.createdAt.toISOString());
    expect(res.body.updatedAt).toBe(rows[0]?.updatedAt.toISOString());
  });

  it("checks that the caller is a member of the body's team, and doesn't call notify", async () => {
    const { app, teamId, callerId, users, notify } = setupTeam();

    await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Order whiteboard pens" })
      .expect(201);

    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, callerId) }]);
    expect(notify.calls).toEqual([]);
  });

  it("ignores creatorId, assigneeId, status, id and unknown keys in the body", async () => {
    const { app, teamId, callerId } = setupTeam();
    const forged = randomUUID();

    const res = await request(app).post("/tasks").set("x-user-id", callerId).send({
      teamId,
      title: "Refill the stapler",
      id: forged,
      creatorId: forged,
      assigneeId: forged,
      status: "DONE",
      colour: "green",
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ creatorId: callerId, assigneeId: null, status: "TODO" });
    expect(res.body.id).not.toBe(forged);
    expect(res.body).not.toHaveProperty("colour");
    const [row] = await rowsFor(teamId);
    expect(row).toMatchObject({ creatorId: callerId, assigneeId: null, status: "TODO" });
  });

  it("trims the title and description", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "  Sweep the porch \n", description: "  Front only  " });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: "Sweep the porch", description: "Front only" });
  });

  it.each([
    ["an empty string", ""],
    ["only whitespace", "   "],
    ["null", null],
  ])("stores a description that is %s as null", async (_label, description) => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Check the post", description });

    expect(res.status).toBe(201);
    expect(res.body.description).toBeNull();
    expect((await rowsFor(teamId))[0]?.description).toBeNull();
  });

  it("accepts a 200-character title (after trimming) and a 10,000-character description", async () => {
    const { app, teamId, callerId } = setupTeam();
    const title = "t".repeat(200);
    const description = "d".repeat(10_000);

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: `  ${title}  `, description });

    expect(res.status).toBe(201);
    expect(res.body.title).toBe(title);
    expect(res.body.description).toBe(description);
  });

  it.each(["2027-03-05", "2027-12-31", "2028-02-29"])("round-trips dueDate %s", async (dueDate) => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "File the receipts", dueDate });

    expect(res.status).toBe(201);
    expect(res.body.dueDate).toBe(dueDate);
    expect((await rowsFor(teamId))[0]?.dueDate?.toISOString()).toBe(`${dueDate}T00:00:00.000Z`);
  });

  it("accepts dueDate null", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Tidy the shelf", dueDate: null });

    expect(res.status).toBe(201);
    expect(res.body.dueDate).toBeNull();
  });

  it("allows two tasks with the same title", async () => {
    const { app, teamId, callerId } = setupTeam();
    const send = () =>
      request(app).post("/tasks").set("x-user-id", callerId).send({ teamId, title: "Standup" });

    const first = await send();
    const second = await send();

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.id).not.toBe(first.body.id);
  });

  it("logs `task created` with the taskId and teamId", async () => {
    const log = createLogger("tasks");
    const info = vi.spyOn(log, "info");
    const teamId = newTeamId();
    const callerId = randomUUID();
    const app = buildApp({ log, users: fakeUsers([memberFixture(teamId, callerId)]).client });

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "Restock tea" });

    expect(res.status).toBe(201);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: res.body.id, teamId }),
      "task created",
    );
  });

  it("forwards the request ID and caller ID to users", async () => {
    const teamId = newTeamId();
    const callerId = randomUUID();
    const sent: { url: string; headers: Headers }[] = [];
    // The real shared client with a fake fetch, so no network is used.
    const users = createServiceClient({
      service: "users",
      baseUrl: "http://users.test",
      fetch: async (input, init) => {
        sent.push({ url: String(input), headers: new Headers(init?.headers) });
        return Response.json(memberFixture(teamId, callerId));
      },
    });
    const app = buildApp({ users });

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .set("x-request-id", "trace-create-0001")
      .send({ teamId, title: "Trace me" });

    expect(res.status).toBe(201);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(`http://users.test${membershipPath(teamId, callerId)}`);
    expect(sent[0]?.headers.get("x-request-id")).toBe("trace-create-0001");
    expect(sent[0]?.headers.get("x-user-id")).toBe(callerId);
  });
});

describe("POST /tasks: validation (400)", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ["teamId is missing", { teamId: undefined }, "teamId"],
    ["teamId is not a UUID", { teamId: "team-one" }, "teamId"],
    ["title is missing", { title: undefined }, "title"],
    ["title is empty", { title: "" }, "title"],
    ["title is only whitespace", { title: "    " }, "title"],
    ["title is 201 characters", { title: "x".repeat(201) }, "title"],
    ["title is not a string", { title: 42 }, "title"],
    ["description is 10,001 characters", { description: "d".repeat(10_001) }, "description"],
    ["dueDate is a day that doesn't exist", { dueDate: "2026-02-30" }, "dueDate"],
    ["dueDate is 29 February in a common year", { dueDate: "2027-02-29" }, "dueDate"],
    ["dueDate is a timestamp", { dueDate: "2027-03-05T10:00:00.000Z" }, "dueDate"],
    ["dueDate is in another format", { dueDate: "05/03/2027" }, "dueDate"],
    ["dueDate is an empty string", { dueDate: "" }, "dueDate"],
  ];

  it.each(cases)("rejects a body where %s", async (_label, override, field) => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId, title: "A valid title", ...override });

    expect(res.status).toBe(400);
    const { error } = ErrorResponse.parse(res.body);
    expect(error.code).toBe("VALIDATION_FAILED");
    expect(error.requestId).toBe(res.headers["x-request-id"]);
    const details = ValidationErrorDetails.parse(error.details);
    expect(details.fieldErrors[field]?.length).toBeGreaterThan(0);
    expect(Object.keys(details.fieldErrors)).toEqual([field]);
    expect(await countBy(callerId)).toBe(0);
  });

  it.each([
    ["there is no body", undefined],
    ["the body is an array", "[]"],
  ])("returns 400 VALIDATION_FAILED when %s", async (_label, raw) => {
    const { app, callerId } = setupTeam();
    const req = request(app).post("/tasks").set("x-user-id", callerId);

    const res = await (raw === undefined ? req : req.type("json").send(raw));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    const details = ValidationErrorDetails.parse(res.body.error.details);
    expect(details.formErrors.length + Object.keys(details.fieldErrors).length).toBeGreaterThan(0);
    expect(await countBy(callerId)).toBe(0);
  });

  it("returns 400 INVALID_JSON for a body that isn't JSON", async () => {
    const { app, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .type("json")
      .send('{"teamId": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(await countBy(callerId)).toBe(0);
  });
});

describe("POST /tasks: auth, membership and upstream failures", () => {
  it("returns 401 without x-user-id, without calling users or writing", async () => {
    const { app, teamId, users } = setupTeam();

    const res = await request(app).post("/tasks").send({ teamId, title: "Anonymous" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(users.calls).toEqual([]);
    expect(await rowsFor(teamId)).toEqual([]);
  });

  it("returns 404 (not 403) when the caller isn't in the team, and writes nothing", async () => {
    const { app, teamId, users } = setupTeam();
    const outsiderId = randomUUID();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", outsiderId)
      .send({ teamId, title: "Sneaky task" });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(teamId, outsiderId) }]);
    expect(await rowsFor(teamId)).toEqual([]);
  });

  it("returns 404 when a member of one team posts to another team", async () => {
    const { app, callerId, users } = setupTeam();
    const otherTeamId = newTeamId();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .send({ teamId: otherTeamId, title: "Wrong team" });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(users.calls).toEqual([{ method: "GET", path: membershipPath(otherTeamId, callerId) }]);
    expect(await rowsFor(otherTeamId)).toEqual([]);
  });

  it.each([500, 503, undefined])(
    "returns 502 and writes nothing when users fails with status %s",
    async (status) => {
      const teamId = newTeamId();
      const app = buildApp({ users: brokenUsers(status).client });

      const res = await request(app)
        .post("/tasks")
        .set("x-user-id", randomUUID())
        .send({ teamId, title: "Users is down" });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("UPSTREAM_ERROR");
      expect(await rowsFor(teamId)).toEqual([]);
    },
  );
});
