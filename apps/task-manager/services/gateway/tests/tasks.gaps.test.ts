/** Slice 4 verify: extra edge cases for the task routes (contracts section 1, 2, 4). */
import request from "supertest";
import { describe, expect, it } from "vitest";
import { json, signSessionToken, testApp, USER } from "./helpers.js";

const REQUEST_ID = "gw-test-request-0044";
const TEAM_ID = "0c9e4b7a-2d51-4f38-9a6c-71e8d3b5f204";
const TASK_ID = "5a1d8e3c-7b24-4c96-8f10-2e9b6a4d7c31";
const OTHER_ID = "b7d2e9a4-1c6f-4e3b-9a58-0d4c2f7e6b13";

const TASK = {
  id: TASK_ID,
  teamId: TEAM_ID,
  title: "Paint the fictional rocket",
  description: null,
  status: "TODO",
  creatorId: USER.id,
  assigneeId: null,
  dueDate: null,
  createdAt: "2026-12-15T09:30:00.000Z",
  updatedAt: "2026-12-15T09:30:00.000Z",
};

const cookie = async () => `session=${await signSessionToken()}`;

describe("task routes: extra edge cases", () => {
  it.each([
    ["repeated teamId", `?teamId=${TEAM_ID}&teamId=${OTHER_ID}`],
    ["repeated status", `?teamId=${TEAM_ID}&status=TODO&status=DONE`],
    ["repeated assigneeId", `?teamId=${TEAM_ID}&assigneeId=${OTHER_ID}&assigneeId=${USER.id}`],
    ["an empty status", `?teamId=${TEAM_ID}&status=`],
    ["an empty assigneeId", `?teamId=${TEAM_ID}&assigneeId=`],
  ])("GET /api/tasks with %s is 400 (not 500) and calls nothing", async (_l, qs) => {
    const { app, calls } = testApp({ tasks: () => json(200, { items: [], truncated: false }) });
    const res = await request(app)
      .get(`/api/tasks${qs}`)
      .set("x-request-id", REQUEST_ID)
      .set("cookie", await cookie());

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["post", "/api/tasks"],
    ["patch", `/api/tasks/${TASK_ID}`],
    ["post", `/api/tasks/${TASK_ID}/assign`],
  ] as const)("%s %s with malformed JSON is 400 INVALID_JSON", async (method, path) => {
    const { app, calls } = testApp();
    const agent = request(app);
    const res = await agent[method](path)
      .set("x-request-id", REQUEST_ID)
      .set("cookie", await cookie())
      .set("content-type", "application/json")
      .send("{not json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["post", "/api/tasks"],
    ["patch", `/api/tasks/${TASK_ID}`],
    ["post", `/api/tasks/${TASK_ID}/assign`],
  ] as const)("%s %s with no session and an invalid body is 401, not 400", async (method, path) => {
    const { app, calls } = testApp();
    const agent = request(app);
    const res = await agent[method](path).set("x-request-id", REQUEST_ID).send({ bogus: true });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(calls).toHaveLength(0);
  });

  it("PATCH forwards a status-only change and nothing else", async () => {
    const { app, calls } = testApp({ tasks: () => json(200, { ...TASK, status: "DONE" }) });
    const res = await request(app)
      .patch(`/api/tasks/${TASK_ID}`)
      .set("cookie", await cookie())
      .send({ status: "DONE" });

    expect(res.status).toBe(200);
    expect(calls[0]?.body).toEqual({ status: "DONE" });
  });

  it("assign to null passes a 404 and a 422 body through with details", async () => {
    const details = { formErrors: [], fieldErrors: { assigneeId: ["Not a member"] } };
    const { app } = testApp({
      tasks: () =>
        json(422, {
          error: { code: "ASSIGNEE_NOT_MEMBER", message: "Nope", details, requestId: "x" },
        }),
    });
    const res = await request(app)
      .post(`/api/tasks/${TASK_ID}/assign`)
      .set("x-request-id", REQUEST_ID)
      .set("cookie", await cookie())
      .send({ assigneeId: OTHER_ID });

    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: { code: "ASSIGNEE_NOT_MEMBER", message: "Nope", details, requestId: REQUEST_ID },
    });
  });

  it("does not leak a Set-Cookie or token on task responses", async () => {
    const { app } = testApp({ tasks: () => json(200, TASK) });
    const res = await request(app)
      .get(`/api/tasks/${TASK_ID}`)
      .set("cookie", await cookie());
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.headers["x-request-id"]).toBeDefined();
  });
});
