/** Edge cases for `POST /tasks` and `GET /tasks` (docs/contracts.md §1 and §4). */
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { ErrorResponse, TaskResponse } from "@task-manager/shared";
import { cleanUp, setupTeam, testPrisma } from "./helpers.js";

afterAll(cleanUp);

const rowsFor = (teamId: string) => testPrisma().task.findMany({ where: { teamId } });

/** Creates a task and reads it back through the list. */
async function createAndList(fields: Record<string, unknown>) {
  const { app, teamId, callerId } = setupTeam();
  const created = await request(app)
    .post("/tasks")
    .set("x-user-id", callerId)
    .send({ teamId, title: "Edge case", ...fields });
  const listed = await request(app).get("/tasks").query({ teamId }).set("x-user-id", callerId);
  return { created, listed, teamId };
}

describe("dueDate: every accepted value round-trips", () => {
  it.each([
    "0000-01-01",
    "0001-01-01",
    "0050-06-15",
    "0099-12-31",
    "0100-01-01",
    "0999-12-31",
    "1000-01-01",
    "1582-10-10",
    "1969-12-31",
    "2038-01-20",
    "9999-12-31",
  ])("%s is either returned unchanged or rejected with 400", async (dueDate) => {
    const { created, listed, teamId } = await createAndList({ dueDate });

    if (created.status === 400) {
      expect(await rowsFor(teamId)).toEqual([]);
      return;
    }
    expect(created.status).toBe(201);
    expect(created.body.dueDate).toBe(dueDate);
    expect(listed.status).toBe(200);
    expect(listed.body.items[0]?.dueDate).toBe(dueDate);
    TaskResponse.parse(listed.body.items[0]);
  });
});

describe("text: what is returned matches what was sent and stored", () => {
  it.each([
    ["200 UTF-16 units of emoji in the title", { title: "\u{1F600}".repeat(100) }],
    ["10,000 three-byte characters in the description", { description: "漢".repeat(10_000) }],
    ["5,000 four-byte characters in the description", { description: "\u{1F600}".repeat(5_000) }],
    ["a NUL character", { title: "a\u0000b" }],
    ["quotes, backslashes and SQL wildcards", { title: `'"\\%_; DROP TABLE Task; --` }],
  ])("%s", async (_label, fields) => {
    const { created, listed } = await createAndList(fields);

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject(fields);
    expect(listed.body.items[0]).toMatchObject(fields);
  });

  it("a lone surrogate never causes a 500, and the response matches the list", async () => {
    const { created, listed } = await createAndList({ title: "a\uD800b" });

    expect([201, 400]).toContain(created.status);
    if (created.status === 201) expect(listed.body.items[0]?.title).toBe(created.body.title);
  });
});

describe("repeated or structured query params", () => {
  it.each([
    ["status twice", "status=TODO&status=DONE", "status"],
    [
      "assigneeId twice",
      "assigneeId=00000000-0000-4000-8000-000000000001&assigneeId=00000000-0000-4000-8000-000000000002",
      "assigneeId",
    ],
  ])("rejects %s with 400", async (_label, extra, field) => {
    const { app, teamId, callerId, users } = setupTeam();

    const res = await request(app)
      .get(`/tasks?teamId=${teamId}&${extra}`)
      .set("x-user-id", callerId);

    expect(res.status).toBe(400);
    expect(res.body.error.details.fieldErrors[field]?.length).toBeGreaterThan(0);
    expect(users.calls).toEqual([]);
  });

  it("rejects two different teamIds, without checking or listing either", async () => {
    const { app, teamId, callerId, users } = setupTeam();

    const res = await request(app)
      .get(`/tasks?teamId=${teamId}&teamId=00000000-0000-4000-8000-000000000003`)
      .set("x-user-id", callerId);

    expect(res.status).toBe(400);
    expect(users.calls).toEqual([]);
  });

  it.each(["status[a]=TODO", "status[]=TODO", "__proto__=x"])(
    "doesn't 500 on %s",
    async (extra) => {
      const { app, teamId, callerId } = setupTeam();

      const res = await request(app)
        .get(`/tasks?teamId=${teamId}&${extra}`)
        .set("x-user-id", callerId);

      expect(res.status).toBeLessThan(500);
    },
  );
});

describe("bad request bodies are client errors, never 500", () => {
  it.each([
    [
      "a body over 100kb",
      { "content-type": "application/json" },
      JSON.stringify({ title: "Big", description: "d".repeat(200_000) }),
    ],
    [
      "an unsupported charset",
      { "content-type": "application/json; charset=latin1" },
      '{"title":"x"}',
    ],
    [
      "an unsupported content encoding",
      { "content-type": "application/json", "content-encoding": "compress" },
      '{"title":"x"}',
    ],
  ])("%s", async (_label, headers, body) => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .set(headers)
      .send(body);

    expect(res.status).toBe(400);
    expect(ErrorResponse.parse(res.body).error.code).toBe("VALIDATION_FAILED");
    expect(await rowsFor(teamId)).toEqual([]);
  });

  it("a corrupt gzip body is a 400 VALIDATION_FAILED", async () => {
    const { app, teamId, callerId } = setupTeam();

    const res = await request(app)
      .post("/tasks")
      .set("x-user-id", callerId)
      .set({ "content-type": "application/json", "content-encoding": "gzip" })
      .send('{"title":"not actually gzipped"}');

    expect(res.status).toBe(400);
    expect(ErrorResponse.parse(res.body).error.code).toBe("VALIDATION_FAILED");
    expect(await rowsFor(teamId)).toEqual([]);
  });
});
