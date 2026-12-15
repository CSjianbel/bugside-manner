/**
 * Slice 3: team routes.
 * Written from docs/contracts.md sections 1-3 and the shared contracts.
 */
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  ApiTeamListResponse,
  ApiTeamMemberListResponse,
  ApiTeamMemberResponse,
  ApiTeamResponse,
} from "@task-manager/shared";
import { json, signSessionToken, testApp, USER, type Responder } from "./helpers.js";

const REQUEST_ID = "gw-test-request-0003";

const TEAM_ID = "0c9e4b7a-2d51-4f38-9a6c-71e8d3b5f204";

const TEAM = {
  id: TEAM_ID,
  name: "Fictional Rocket Team",
  createdBy: USER.id,
  createdAt: "2026-12-15T09:30:00.000Z",
  myRole: "OWNER",
};

const MEMBER = {
  teamId: TEAM_ID,
  userId: "b7d2e9a4-1c6f-4e3b-9a58-0d4c2f7e6b13",
  name: "Grace Fictional",
  email: "grace.fictional@example.test",
  role: "MEMBER",
  joinedAt: "2026-12-15T10:00:00.000Z",
};

const MEMBERS_PATH = `/api/teams/${TEAM_ID}/members`;

type Route = {
  label: string;
  method: "get" | "post";
  path: string;
  upstreamPath: string;
  body?: Record<string, unknown>;
  status: number;
  reply: unknown;
  schema: { safeParse: (v: unknown) => { success: boolean } };
};

const ROUTES: Route[] = [
  {
    label: "GET /api/teams",
    method: "get",
    path: "/api/teams",
    upstreamPath: "/teams",
    status: 200,
    reply: { items: [TEAM] },
    schema: ApiTeamListResponse,
  },
  {
    label: "POST /api/teams",
    method: "post",
    path: "/api/teams",
    upstreamPath: "/teams",
    body: { name: TEAM.name },
    status: 201,
    reply: TEAM,
    schema: ApiTeamResponse,
  },
  {
    label: "GET /api/teams/:teamId/members",
    method: "get",
    path: MEMBERS_PATH,
    upstreamPath: `/teams/${TEAM_ID}/members`,
    status: 200,
    reply: { items: [MEMBER] },
    schema: ApiTeamMemberListResponse,
  },
  {
    label: "POST /api/teams/:teamId/members",
    method: "post",
    path: MEMBERS_PATH,
    upstreamPath: `/teams/${TEAM_ID}/members`,
    body: { email: MEMBER.email },
    status: 201,
    reply: MEMBER,
    schema: ApiTeamMemberResponse,
  },
];

const cookie = async () => `session=${await signSessionToken()}`;

/** Sends a route's request, signed in unless `session` is given. */
async function send(
  app: ReturnType<typeof testApp>["app"],
  route: Pick<Route, "method" | "path" | "body">,
  session?: string,
) {
  const http = request(app);
  const req = http[route.method](route.path)
    .set("x-request-id", REQUEST_ID)
    .set("cookie", session ?? (await cookie()));
  return route.body === undefined ? req : req.send(route.body);
}

describe.each(ROUTES)("$label", (route) => {
  const users: Responder = () => json(route.status, route.reply);

  it(`is ${route.status} with the users service's answer`, async () => {
    const { app } = testApp({ users });
    const res = await send(app, route);

    expect(res.status).toBe(route.status);
    expect(res.body).toEqual(route.reply);
    expect(route.schema.safeParse(res.body).success).toBe(true);
  });

  it("calls users once with the method, path, x-user-id, request ID and body", async () => {
    const { app, calls } = testApp({ users });
    const http = request(app);
    await http[route.method](route.path)
      .set("cookie", await cookie())
      .set("x-request-id", REQUEST_ID)
      .set("x-user-id", MEMBER.userId) // spoofed: must be ignored
      .send(route.body);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      service: "users",
      method: route.method.toUpperCase(),
      path: route.upstreamPath,
    });
    expect(calls[0]?.body).toEqual(route.body);
    expect(calls[0]?.headers["x-user-id"]).toBe(USER.id);
    expect(calls[0]?.headers["x-request-id"]).toBe(REQUEST_ID);
  });

  it.each([
    ["no cookie", ""],
    ["a cookie that is not a JWT", "session=not-a-jwt"],
  ])("is 401 with %s, without calling users", async (_label, session) => {
    const { app, calls } = testApp({ users });
    const res = await send(app, route, session);

    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", requestId: REQUEST_ID });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [403, "FORBIDDEN", undefined],
    [404, "NOT_FOUND", undefined],
    [404, "NOT_FOUND", { formErrors: [], fieldErrors: { email: ["No user has that email"] } }],
    [409, "CONFLICT", { formErrors: [], fieldErrors: { email: ["Already a member"] } }],
  ])("passes an upstream %i %s through (details: %o)", async (status, code, details) => {
    const error = { code, message: "Made-up upstream message", ...(details && { details }) };
    const { app } = testApp({
      users: () => json(status, { error: { ...error, requestId: "users-internal-id-99" } }),
    });
    const res = await send(app, route);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { ...error, requestId: REQUEST_ID } });
  });

  const broken: [string, Responder][] = [
    [
      "users answers 500",
      () => json(500, { error: { code: "INTERNAL", message: "secret internal detail" } }),
    ],
    [
      "the connection fails",
      () => {
        throw new TypeError("fetch failed: secret internal detail");
      },
    ],
    [
      "the success body has the wrong shape",
      () => json(route.status, { oops: "secret internal detail" }),
    ],
    [
      "the success body is not JSON",
      () => new Response("secret internal detail", { status: route.status }),
    ],
  ];

  it.each(broken)("is 502 UPSTREAM_ERROR, leaking nothing, when %s", async (_label, respond) => {
    const { app } = testApp({ users: respond });
    const res = await send(app, route);

    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({ code: "UPSTREAM_ERROR", requestId: REQUEST_ID });
    expect(res.text).not.toContain("secret internal detail");
  });
});

describe("upstream responses with extra fields", () => {
  const leaky = { ...MEMBER, passwordHash: "$2b$10$made-up-hash" };
  const cases: [string, Route["method"], unknown, number][] = [
    ["member list item", "get", { items: [leaky] }, 200],
    ["added member", "post", leaky, 201],
  ];

  it.each(cases)(
    "502, not a leak, for a %s with passwordHash",
    async (_l, method, reply, status) => {
      const { app } = testApp({ users: () => json(status, reply) });
      const body = method === "post" ? { email: MEMBER.email } : undefined;
      const res = await send(app, { method, path: MEMBERS_PATH, body });

      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("UPSTREAM_ERROR");
      expect(res.text).not.toContain("$2b$10$");
    },
  );

  // TeamResponse is not strict: the extra key may be stripped or refused, never sent on.
  const teamCases: [string, Route["method"], unknown][] = [
    ["team list", "get", { items: [{ ...TEAM, passwordHash: "$2b$10$made-up-hash" }] }],
    ["created team", "post", { ...TEAM, passwordHash: "$2b$10$made-up-hash" }],
  ];

  it.each(teamCases)("never passes a passwordHash on in a %s", async (_label, method, reply) => {
    const { app, calls } = testApp({ users: () => json(method === "post" ? 201 : 200, reply) });
    const body = method === "post" ? { name: TEAM.name } : undefined;
    const res = await send(app, { method, path: "/api/teams", body });

    expect(calls).toHaveLength(1);
    expect(res.status).not.toBe(404);
    expect(res.text).not.toContain("$2b$10$");
    // Either refused (502) or stripped down to exactly the clean team.
    if (res.status < 300) {
      expect(res.body).toEqual(method === "post" ? TEAM : { items: [TEAM] });
    } else {
      expect(res.status).toBe(502);
    }
  });
});

describe("team input", () => {
  it("does not forward a query string on GET /api/teams", async () => {
    const { app, calls } = testApp({ users: () => json(200, { items: [] }) });
    const res = await send(app, {
      method: "get",
      path: `/api/teams?memberId=${MEMBER.userId}&x=1`,
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [] });
    expect(calls.map((c) => c.path)).toEqual(["/teams"]);
  });

  it("forwards the parsed team name: trimmed, unknown keys stripped", async () => {
    const { app, calls } = testApp({ users: () => json(201, TEAM) });
    const res = await send(app, {
      method: "post",
      path: "/api/teams",
      body: { name: `  ${TEAM.name}  `, createdBy: MEMBER.userId, myRole: "OWNER" },
    });

    expect(res.status).toBe(201);
    expect(calls[0]?.body).toEqual({ name: TEAM.name });
  });

  it("forwards the parsed email: trimmed, lowercased, role stripped", async () => {
    const { app, calls } = testApp({ users: () => json(201, MEMBER) });
    const res = await send(app, {
      method: "post",
      path: MEMBERS_PATH,
      body: { email: "  Grace.Fictional@Example.TEST ", role: "OWNER" },
    });

    expect(res.status).toBe(201);
    expect(calls[0]?.body).toEqual({ email: MEMBER.email });
  });

  const badBodies: [string, string, Record<string, unknown>, string][] = [
    ["/api/teams", "no name", {}, "name"],
    ["/api/teams", "a blank name", { name: "   " }, "name"],
    ["/api/teams", "a 101-character name", { name: "x".repeat(101) }, "name"],
    ["/api/teams", "a numeric name", { name: 7 }, "name"],
    [MEMBERS_PATH, "no email", {}, "email"],
    [MEMBERS_PATH, "an invalid email", { email: "not-an-email" }, "email"],
    [MEMBERS_PATH, "a 256+ character email", { email: `${"a".repeat(250)}@example.test` }, "email"],
  ];

  it.each(badBodies)("POST %s: 400 for %s", async (path, _label, body, field) => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "post", path, body });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.requestId).toBe(REQUEST_ID);
    expect(res.body.error.details.fieldErrors[field]).toEqual(expect.any(Array));
    expect(calls).toHaveLength(0);
  });

  const badIds = [
    "7",
    "not-a-uuid",
    `${TEAM_ID}x`,
    `${TEAM_ID}%2F..%2F..%2Fusers`,
    `${TEAM_ID}%2Fmembers%2F${MEMBER.userId}`,
    "..%2Fusers",
    `${TEAM_ID}%3Fids%3D1`,
  ];

  it.each(badIds)("GET and POST members: 400 for teamId %s", async (teamId) => {
    const { app, calls } = testApp();
    const path = `/api/teams/${teamId}/members`;

    for (const res of [
      await send(app, { method: "get", path }),
      await send(app, { method: "post", path, body: { email: MEMBER.email } }),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
    }
    expect(calls).toHaveLength(0);
  });
});

describe("internal users routes are not exposed", () => {
  it.each([
    `${MEMBERS_PATH}/${MEMBER.userId}`,
    `/api/users?ids=${USER.id}`,
    `/api/users/${USER.id}`,
  ])("GET %s is 404 and calls nothing", async (path) => {
    const { app, calls } = testApp();
    const res = await send(app, { method: "get", path });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(calls).toHaveLength(0);
  });
});
