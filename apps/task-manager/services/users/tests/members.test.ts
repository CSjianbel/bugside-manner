// GET/POST /teams/:teamId/members and GET /teams/:teamId/members/:userId: docs/contracts.md section 3.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  TeamMemberListResponse,
  TeamMemberResponse,
  ValidationErrorDetails,
  type TeamRole,
} from "@task-manager/shared";
import { buildTestApp, expectError, expectValidationFailed } from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
const { app } = buildTestApp(prisma);

beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

const MISSING_ID = "00000000-0000-4000-8000-0000000000aa";

function createUser(name: string) {
  return prisma.user.create({
    data: {
      email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
      name,
      passwordHash: "not-a-real-password-hash",
    },
  });
}

type SeedMember = { userId: string; role: TeamRole; joinedAt?: string };

function seedTeam(createdBy: string, members: SeedMember[], name = "Night Shift") {
  return prisma.team.create({
    data: {
      name,
      createdBy,
      members: {
        create: members.map(({ joinedAt, ...m }) => ({
          ...m,
          ...(joinedAt ? { joinedAt: new Date(joinedAt) } : {}),
        })),
      },
    },
  });
}

/** An owner, a plain member, an outsider and a team of the first two. */
async function setup() {
  const owner = await createUser("Robin Vale");
  const member = await createUser("Sam Okafor");
  const outsider = await createUser("Kit Alvarez");
  const team = await seedTeam(owner.id, [
    { userId: owner.id, role: "OWNER", joinedAt: "2026-12-01T09:00:00.000Z" },
    { userId: member.id, role: "MEMBER", joinedAt: "2026-12-02T09:00:00.000Z" },
  ]);
  return { owner, member, outsider, team };
}

function getMembers(teamId: string, callerId?: string) {
  const req = request(app).get(`/teams/${teamId}/members`);
  if (callerId !== undefined) req.set("x-user-id", callerId);
  return req;
}

function postMember(teamId: string, callerId: string | undefined, body: object, target = app) {
  const req = request(target).post(`/teams/${teamId}/members`);
  if (callerId !== undefined) req.set("x-user-id", callerId);
  return req.send(body);
}

function checkMember(teamId: string, userId: string, callerId?: string) {
  const req = request(app).get(`/teams/${teamId}/members/${userId}`);
  if (callerId !== undefined) req.set("x-user-id", callerId);
  return req;
}

function expectNoSecrets(res: request.Response) {
  expect(res.text).not.toMatch(/passwordHash|password/i);
  expect(res.text).not.toContain("not-a-real-password-hash");
}

describe("GET /teams/:teamId/members", () => {
  it("lists the members with name and email, owner first, to any member", async () => {
    const { owner, member, team } = await setup();

    for (const caller of [owner, member]) {
      const res = await getMembers(team.id, caller.id);

      expect(res.status, res.text).toBe(200);
      expect(Object.keys(res.body as object)).toEqual(["items"]);
      expect(TeamMemberListResponse.parse(res.body).items).toEqual([
        {
          teamId: team.id,
          userId: owner.id,
          name: "Robin Vale",
          email: "robin.vale@example.test",
          role: "OWNER",
          joinedAt: "2026-12-01T09:00:00.000Z",
        },
        {
          teamId: team.id,
          userId: member.id,
          name: "Sam Okafor",
          email: "sam.okafor@example.test",
          role: "MEMBER",
          joinedAt: "2026-12-02T09:00:00.000Z",
        },
      ]);
      expectNoSecrets(res);
    }
  });

  it("orders by joinedAt ascending, not by insertion order", async () => {
    const a = await createUser("Ada One");
    const b = await createUser("Bo Two");
    const c = await createUser("Cy Three");
    const team = await seedTeam(b.id, [
      { userId: c.id, role: "MEMBER", joinedAt: "2026-12-03T09:00:00.000Z" },
      { userId: b.id, role: "OWNER", joinedAt: "2026-12-01T09:00:00.000Z" },
      { userId: a.id, role: "MEMBER", joinedAt: "2026-12-02T09:00:00.000Z" },
    ]);

    const res = await getMembers(team.id, a.id);

    expect(res.status, res.text).toBe(200);
    expect(TeamMemberListResponse.parse(res.body).items.map((m) => m.userId)).toEqual([
      b.id,
      a.id,
      c.id,
    ]);
  });

  it("breaks joinedAt ties by ascending userId", async () => {
    const owner = await createUser("Robin Vale");
    const ids = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000010${n}`);
    for (const [i, id] of ids.entries()) {
      await prisma.user.create({
        data: { id, email: `tie${i}@example.test`, name: `Tie ${i}`, passwordHash: "x" },
      });
    }
    const joinedAt = "2026-12-02T09:00:00.000Z";
    const team = await seedTeam(owner.id, [
      { userId: owner.id, role: "OWNER", joinedAt: "2026-12-01T09:00:00.000Z" },
      ...[2, 0, 3, 1].map((i) => ({ userId: ids[i]!, role: "MEMBER" as const, joinedAt })),
    ]);

    const res = await getMembers(team.id, owner.id);

    expect(res.status, res.text).toBe(200);
    expect(TeamMemberListResponse.parse(res.body).items.map((m) => m.userId)).toEqual([
      owner.id,
      ...ids,
    ]);
  });

  it("only lists the members of the requested team", async () => {
    const { owner, team } = await setup();
    const other = await createUser("Lee Park");
    await seedTeam(other.id, [{ userId: other.id, role: "OWNER" }], "Other");

    const res = await getMembers(team.id, owner.id);

    expect(TeamMemberListResponse.parse(res.body).items).toHaveLength(2);
  });

  it("answers 404 to a non-member, as for a missing team, never 403", async () => {
    const { outsider, team } = await setup();

    const found = expectError(await getMembers(team.id, outsider.id), 404, "NOT_FOUND");
    const missing = expectError(await getMembers(MISSING_ID, outsider.id), 404, "NOT_FOUND");

    expect(found.message).toBe(missing.message);
  });

  it("answers 404 for a missing team to an existing user", async () => {
    const { owner } = await setup();

    expectError(await getMembers(MISSING_ID, owner.id), 404, "NOT_FOUND");
  });

  it("answers 400 for a team id that is not a UUID", async () => {
    const { owner } = await setup();

    expectValidationFailed(await getMembers("not-a-uuid", owner.id), ["teamId"]);
  });

  it.each([
    ["no x-user-id", undefined],
    ["an empty x-user-id", ""],
  ])("answers 401 with %s", async (_case, header) => {
    const { team } = await setup();

    expectError(await getMembers(team.id, header), 401, "UNAUTHENTICATED");
  });
});

describe("POST /teams/:teamId/members", () => {
  it("lets the OWNER add a user by email: 201, role MEMBER, stored", async () => {
    const { owner, outsider, team } = await setup();

    const res = await postMember(team.id, owner.id, { email: outsider.email });

    expect(res.status, res.text).toBe(201);
    const added = TeamMemberResponse.parse(res.body);
    const stored = await prisma.teamMember.findUniqueOrThrow({
      where: { teamId_userId: { teamId: team.id, userId: outsider.id } },
    });
    expect(res.body).toEqual({
      teamId: team.id,
      userId: outsider.id,
      name: "Kit Alvarez",
      email: "kit.alvarez@example.test",
      role: "MEMBER",
      joinedAt: stored.joinedAt.toISOString(),
    });
    expect(added.role).toBe("MEMBER");
    expect(stored.role).toBe("MEMBER");
    expectNoSecrets(res);
  });

  it("makes the new member visible in the list and the membership check", async () => {
    const { owner, member, outsider, team } = await setup();

    const res = await postMember(team.id, owner.id, { email: outsider.email });
    expect(res.status, res.text).toBe(201);

    const list = await getMembers(team.id, outsider.id);
    expect(list.status, list.text).toBe(200);
    const items = TeamMemberListResponse.parse(list.body).items;
    expect(items.map((m) => m.userId)).toEqual([owner.id, member.id, outsider.id]);
    expect((await checkMember(team.id, outsider.id, owner.id)).status).toBe(200);
  });

  it("trims and lowercases the email", async () => {
    const { owner, outsider, team } = await setup();

    const res = await postMember(team.id, owner.id, { email: "  Kit.Alvarez@EXAMPLE.test \n" });

    expect(res.status, res.text).toBe(201);
    expect(TeamMemberResponse.parse(res.body).userId).toBe(outsider.id);
  });

  it("ignores unknown keys such as role, so a MEMBER cannot be made OWNER", async () => {
    const { owner, outsider, team } = await setup();

    const res = await postMember(team.id, owner.id, {
      email: outsider.email,
      role: "OWNER",
      userId: owner.id,
    });

    expect(res.status, res.text).toBe(201);
    expect(TeamMemberResponse.parse(res.body)).toMatchObject({
      userId: outsider.id,
      role: "MEMBER",
    });
  });

  it.each([
    ["missing", {}],
    ["empty", { email: "" }],
    ["not an email", { email: "not-an-email" }],
    ["not a string", { email: 42 }],
    ["null", { email: null }],
    ["longer than 255 characters", { email: `${"a".repeat(250)}@example.test` }],
  ])("answers 400 when the email is %s, and adds nobody", async (_case, body) => {
    const { owner, team } = await setup();

    expectValidationFailed(await postMember(team.id, owner.id, body), ["email"]);
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it("answers 400 when there is no body", async () => {
    const { owner, team } = await setup();

    const res = await request(app).post(`/teams/${team.id}/members`).set("x-user-id", owner.id);

    expectError(res, 400, "VALIDATION_FAILED");
  });

  it("answers 400 for a team id that is not a UUID", async () => {
    const { owner, outsider } = await setup();

    const res = await postMember("not-a-uuid", owner.id, { email: outsider.email });

    expectValidationFailed(res, ["teamId"]);
  });

  it.each([
    ["a valid body", { email: "kit.alvarez@example.test" }],
    ["an invalid body (401 comes before 400)", {}],
  ])("answers 401 without x-user-id, with %s", async (_case, body) => {
    const { team } = await setup();

    expectError(await postMember(team.id, undefined, body), 401, "UNAUTHENTICATED");
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it("answers 401 for an empty x-user-id", async () => {
    const { team, outsider } = await setup();

    expectError(await postMember(team.id, "", { email: outsider.email }), 401, "UNAUTHENTICATED");
  });

  it("answers 400 before 404 and 403: an invalid body from a non-member or a MEMBER", async () => {
    const { member, outsider, team } = await setup();

    expectValidationFailed(await postMember(team.id, outsider.id, {}), ["email"]);
    expectValidationFailed(await postMember(MISSING_ID, outsider.id, {}), ["email"]);
    expectValidationFailed(await postMember(team.id, member.id, {}), ["email"]);
  });

  it("answers 404 for a missing team, even for an unknown email", async () => {
    const { owner } = await setup();

    const error = expectError(
      await postMember(MISSING_ID, owner.id, { email: "nobody@example.test" }),
      404,
      "NOT_FOUND",
    );
    expect(error.details).toBeUndefined();
  });

  it("answers 404 to a non-member caller, not 403, and does not reveal whether the email exists", async () => {
    const { outsider, team } = await setup();

    for (const email of ["nobody@example.test", outsider.email, "robin.vale@example.test"]) {
      const error = expectError(
        await postMember(team.id, outsider.id, { email }),
        404,
        "NOT_FOUND",
      );
      expect(error.details).toBeUndefined();
    }
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it("answers 403 FORBIDDEN to a MEMBER, whatever the email, and adds nobody", async () => {
    const { member, outsider, team } = await setup();

    for (const email of [outsider.email, "nobody@example.test", "robin.vale@example.test"]) {
      expectError(await postMember(team.id, member.id, { email }), 403, "FORBIDDEN");
    }
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it("answers 404 with fieldErrors.email when no user has that email", async () => {
    const { owner, team } = await setup();

    const error = expectError(
      await postMember(team.id, owner.id, { email: "nobody@example.test" }),
      404,
      "NOT_FOUND",
    );

    const details = ValidationErrorDetails.parse(error.details);
    expect(details.fieldErrors.email?.length).toBeGreaterThan(0);
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it.each([
    ["a member", "sam.okafor@example.test"],
    ["the owner themself", "robin.vale@example.test"],
    ["a member, in other letter case", " SAM.Okafor@Example.Test "],
  ])("answers 409 with fieldErrors.email when the email belongs to %s", async (_case, email) => {
    const { owner, team } = await setup();

    const error = expectError(await postMember(team.id, owner.id, { email }), 409, "CONFLICT");

    const details = ValidationErrorDetails.parse(error.details);
    expect(details.fieldErrors.email?.length).toBeGreaterThan(0);
    expect(await prisma.teamMember.count()).toBe(2);
  });

  it("does not change the role or joinedAt of an existing member on a duplicate add", async () => {
    const { owner, member, team } = await setup();

    await postMember(team.id, owner.id, { email: member.email });

    const stored = await prisma.teamMember.findUniqueOrThrow({
      where: { teamId_userId: { teamId: team.id, userId: member.id } },
    });
    expect(stored.role).toBe("MEMBER");
    expect(stored.joinedAt.toISOString()).toBe("2026-12-02T09:00:00.000Z");
  });

  it("allows a user in another team to be added here", async () => {
    const { owner, outsider, team } = await setup();
    await seedTeam(outsider.id, [{ userId: outsider.id, role: "OWNER" }], "Elsewhere");

    const res = await postMember(team.id, owner.id, { email: outsider.email });

    expect(res.status, res.text).toBe(201);
  });

  it("answers one 201 and one 409 for two simultaneous adds of the same email", async () => {
    const { owner, outsider, team } = await setup();

    const results = await Promise.all([
      postMember(team.id, owner.id, { email: outsider.email }),
      postMember(team.id, owner.id, { email: outsider.email }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expectError(loser, 409, "CONFLICT");
    expect(await prisma.teamMember.count({ where: { teamId: team.id, userId: outsider.id } })).toBe(
      1,
    );
  });

  it("logs `member added` once with the team and user ids, only on success", async () => {
    const { owner, member, outsider, team } = await setup();
    const captured = buildTestApp(prisma);

    expectError(
      await postMember(team.id, owner.id, { email: member.email }, captured.app),
      409,
      "CONFLICT",
    );
    expectError(
      await postMember(team.id, member.id, { email: outsider.email }, captured.app),
      403,
      "FORBIDDEN",
    );
    expect(captured.logs.withMessage("member added")).toEqual([]);

    const res = await postMember(team.id, owner.id, { email: outsider.email }, captured.app);

    expect(res.status, res.text).toBe(201);
    expect(captured.logs.withMessage("member added")).toEqual([
      expect.objectContaining({ level: "info", teamId: team.id, userId: outsider.id }),
    ]);
  });
});

describe("GET /teams/:teamId/members/:userId (membership check)", () => {
  it("answers 200 with the member, including name and email", async () => {
    const { owner, member, team } = await setup();

    const res = await checkMember(team.id, member.id, owner.id);

    expect(res.status, res.text).toBe(200);
    expect(res.body).toEqual({
      teamId: team.id,
      userId: member.id,
      name: "Sam Okafor",
      email: "sam.okafor@example.test",
      role: "MEMBER",
      joinedAt: "2026-12-02T09:00:00.000Z",
    });
    TeamMemberResponse.parse(res.body);
    expectNoSecrets(res);
  });

  it("reports the OWNER role for the owner", async () => {
    const { owner, team } = await setup();

    const res = await checkMember(team.id, owner.id, owner.id);

    expect(TeamMemberResponse.parse(res.body).role).toBe("OWNER");
  });

  it("works for any caller with x-user-id, even one who is not in the team", async () => {
    const { outsider, member, team } = await setup();

    const res = await checkMember(team.id, member.id, outsider.id);

    expect(res.status, res.text).toBe(200);
    expect(TeamMemberResponse.parse(res.body).userId).toBe(member.id);
  });

  it("answers 404 when the user exists but is not in the team", async () => {
    const { owner, outsider, team } = await setup();

    expectError(await checkMember(team.id, outsider.id, owner.id), 404, "NOT_FOUND");
  });

  it("answers 404 when the user does not exist", async () => {
    const { owner, team } = await setup();

    expectError(await checkMember(team.id, MISSING_ID, owner.id), 404, "NOT_FOUND");
  });

  it("answers 404 when the team does not exist", async () => {
    const { owner } = await setup();

    expectError(await checkMember(MISSING_ID, owner.id, owner.id), 404, "NOT_FOUND");
  });

  it("answers 404 when the user belongs to a different team only", async () => {
    const { owner, outsider, team } = await setup();
    await seedTeam(outsider.id, [{ userId: outsider.id, role: "OWNER" }], "Elsewhere");

    expectError(await checkMember(team.id, outsider.id, owner.id), 404, "NOT_FOUND");
  });

  it.each([
    ["teamId", "not-a-uuid", undefined],
    ["userId", undefined, "not-a-uuid"],
  ])("answers 400 for a bad %s", async (field, badTeam, badUser) => {
    const { owner, team } = await setup();

    const res = await checkMember(badTeam ?? team.id, badUser ?? owner.id, owner.id);

    expectValidationFailed(res, [field]);
  });

  it("answers 400 naming both fields when both ids are bad", async () => {
    const { owner } = await setup();

    expectValidationFailed(await checkMember("nope", "nope", owner.id), ["teamId", "userId"]);
  });

  it.each([
    ["no x-user-id", undefined],
    ["an empty x-user-id", ""],
  ])("answers 401 with %s", async (_case, header) => {
    const { member, team } = await setup();

    expectError(await checkMember(team.id, member.id, header), 401, "UNAUTHENTICATED");
  });
});
