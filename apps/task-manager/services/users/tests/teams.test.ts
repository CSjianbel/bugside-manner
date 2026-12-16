// POST /teams and GET /teams: docs/contracts.md section 3.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { TeamListResponse, TeamResponse, type TeamRole } from "@task-manager/shared";
import { buildTestApp, expectError, expectValidationFailed } from "./helpers/app.js";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
const { app } = buildTestApp(prisma);

beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

function createUser(name: string) {
  return prisma.user.create({
    data: {
      email: `${name.toLowerCase().replaceAll(" ", ".")}@example.test`,
      name,
      passwordHash: "not-a-real-password-hash",
    },
  });
}

type SeedTeam = {
  id?: string;
  name: string;
  createdAt: string;
  createdBy: string;
  members: { userId: string; role: TeamRole; joinedAt?: string }[];
};

/** Inserts a team and its members, and returns the team row. */
function seedTeam({ members, createdAt, ...team }: SeedTeam) {
  return prisma.team.create({
    data: { ...team, createdAt: new Date(createdAt), members: { create: members } },
  });
}

function postTeam(callerId: string, body: object, target = app) {
  return request(target).post("/teams").set("x-user-id", callerId).send(body);
}

/** The caller's list, checked against the contract. */
async function listTeams(callerId: string, query = ""): Promise<TeamResponse[]> {
  const res = await request(app).get(`/teams${query}`).set("x-user-id", callerId);
  expect(res.status, res.text).toBe(200);
  expect(Object.keys(res.body as object)).toEqual(["items"]);
  return TeamListResponse.parse(res.body).items;
}

async function expectNothingStored() {
  expect(await prisma.team.count()).toBe(0);
  expect(await prisma.teamMember.count()).toBe(0);
}

describe("POST /teams", () => {
  it("answers 201 with the team, the caller as creator and OWNER", async () => {
    const caller = await createUser("Robin Vale");

    const res = await postTeam(caller.id, { name: "Night Shift" });

    expect(res.status, res.text).toBe(201);
    const team = TeamResponse.parse(res.body);
    const stored = await prisma.team.findUniqueOrThrow({ where: { id: team.id } });
    expect(res.body).toEqual({
      id: stored.id,
      name: "Night Shift",
      createdBy: caller.id,
      createdAt: stored.createdAt.toISOString(),
      myRole: "OWNER",
    });
    expect(await prisma.teamMember.findMany()).toEqual([
      expect.objectContaining({ teamId: team.id, userId: caller.id, role: "OWNER" }),
    ]);
  });

  it.each([
    ["is trimmed", "  Night Shift \n", "Night Shift"],
    ["may be 1 character", "A", "A"],
    ["may be 100 characters", "x".repeat(100), "x".repeat(100)],
    ["is measured after trimming", `  ${"x".repeat(100)}  `, "x".repeat(100)],
  ])("accepts a name that %s", async (_case, name, expected) => {
    const caller = await createUser("Robin Vale");

    const res = await postTeam(caller.id, { name });

    expect(res.status, res.text).toBe(201);
    expect(TeamResponse.parse(res.body).name).toBe(expected);
    expect((await prisma.team.findFirstOrThrow()).name).toBe(expected);
  });

  it("allows two teams with the same name", async () => {
    const caller = await createUser("Robin Vale");

    const first = await postTeam(caller.id, { name: "Night Shift" });
    const second = await postTeam(caller.id, { name: "Night Shift" });

    expect(first.status, first.text).toBe(201);
    expect(second.status, second.text).toBe(201);
    expect(TeamResponse.parse(second.body).id).not.toBe(TeamResponse.parse(first.body).id);
    expect(await prisma.team.count()).toBe(2);
  });

  it("ignores unknown keys, so the creator cannot be chosen in the body", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");

    const res = await postTeam(caller.id, {
      name: "Night Shift",
      createdBy: other.id,
      userId: other.id,
      myRole: "MEMBER",
    });

    expect(res.status, res.text).toBe(201);
    expect(TeamResponse.parse(res.body)).toMatchObject({ createdBy: caller.id, myRole: "OWNER" });
    expect(await prisma.teamMember.findMany()).toEqual([
      expect.objectContaining({ userId: caller.id, role: "OWNER" }),
    ]);
  });

  it.each([
    ["missing", {}],
    ["empty", { name: "" }],
    ["only spaces", { name: "   " }],
    ["101 characters", { name: "x".repeat(101) }],
    ["not a string", { name: 42 }],
    ["null", { name: null }],
  ])("answers 400 when the name is %s, and stores nothing", async (_case, body) => {
    const caller = await createUser("Robin Vale");

    const res = await postTeam(caller.id, body);

    expectValidationFailed(res, ["name"]);
    await expectNothingStored();
  });

  it("answers 400 when there is no body", async () => {
    const caller = await createUser("Robin Vale");

    const res = await request(app).post("/teams").set("x-user-id", caller.id);

    expectError(res, 400, "VALIDATION_FAILED");
    await expectNothingStored();
  });

  it.each([
    ["a valid body", { name: "Night Shift" }],
    ["an invalid body (401 comes before 400)", {}],
  ])("answers 401 without x-user-id, with %s", async (_case, body) => {
    const res = await request(app).post("/teams").send(body);

    expectError(res, 401, "UNAUTHENTICATED");
    await expectNothingStored();
  });

  it("answers 401 for an empty x-user-id", async () => {
    const res = await postTeam("", { name: "Night Shift" });

    expectError(res, 401, "UNAUTHENTICATED");
    await expectNothingStored();
  });

  it("logs `team created` once", async () => {
    const caller = await createUser("Robin Vale");
    const captured = buildTestApp(prisma);

    const res = await postTeam(caller.id, { name: "Night Shift" }, captured.app);

    expect(res.status, res.text).toBe(201);
    expect(captured.logs.withMessage("team created")).toEqual([
      expect.objectContaining({ level: "info" }),
    ]);
  });
});

describe("POST /teams with an unknown caller", () => {
  it("answers 401, not 500, when x-user-id names no user", async () => {
    const res = await postTeam("00000000-0000-4000-8000-000000000000", { name: "Ghost team" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(await prisma.team.count()).toBe(0);
  });
});

describe("POST /teams transaction", () => {
  // A temporary database constraint makes the OWNER membership insert fail, however
  // the service writes it (nested create, interactive or batch transaction).
  // Note: this runs DDL (ALTER TABLE) on the shared test DB, so it relies on test
  // files running serially; the constraint is dropped in `finally`.
  const CONSTRAINT = "test_reject_owner";

  it("leaves no team behind when the membership insert fails", async () => {
    const caller = await createUser("Robin Vale");
    const captured = buildTestApp(prisma);
    await prisma.$executeRawUnsafe(
      `ALTER TABLE TeamMember ADD CONSTRAINT ${CONSTRAINT} CHECK (role <> 'OWNER')`,
    );
    try {
      // Guards the test itself: the constraint really does reject an OWNER row.
      await expect(
        seedTeam({
          name: "Probe",
          createdAt: "2026-12-01T09:00:00.000Z",
          createdBy: caller.id,
          members: [{ userId: caller.id, role: "OWNER" }],
        }),
      ).rejects.toThrow();

      const res = await postTeam(caller.id, { name: "Night Shift" }, captured.app);

      expectError(res, 500, "INTERNAL");
      await expectNothingStored();
      expect(captured.logs.withMessage("team created")).toEqual([]);
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE TeamMember DROP CHECK ${CONSTRAINT}`);
    }
  });
});

describe("GET /teams", () => {
  it("returns an empty list to a caller with no teams, even when others have some", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");
    await seedTeam({
      name: "Not yours",
      createdAt: "2026-12-01T09:00:00.000Z",
      createdBy: other.id,
      members: [{ userId: other.id, role: "OWNER" }],
    });

    expect(await listTeams(caller.id)).toEqual([]);
  });

  it("lists only the caller's teams, newest first, with the caller's role in each", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");
    // The caller joined the older team last: the order follows the team, not the membership.
    const older = await seedTeam({
      name: "Older",
      createdAt: "2026-12-01T09:00:00.000Z",
      createdBy: other.id,
      members: [
        { userId: other.id, role: "OWNER" },
        { userId: caller.id, role: "MEMBER", joinedAt: "2026-12-10T09:00:00.000Z" },
      ],
    });
    const newer = await seedTeam({
      name: "Newer",
      createdAt: "2026-12-05T09:00:00.000Z",
      createdBy: caller.id,
      members: [
        { userId: caller.id, role: "OWNER", joinedAt: "2026-12-05T09:00:00.000Z" },
        { userId: other.id, role: "MEMBER" },
      ],
    });
    await seedTeam({
      name: "Not yours",
      createdAt: "2026-12-07T09:00:00.000Z",
      createdBy: other.id,
      members: [{ userId: other.id, role: "OWNER" }],
    });

    expect(await listTeams(caller.id)).toEqual([
      {
        id: newer.id,
        name: "Newer",
        createdBy: caller.id,
        createdAt: "2026-12-05T09:00:00.000Z",
        myRole: "OWNER",
      },
      {
        id: older.id,
        name: "Older",
        createdBy: other.id,
        createdAt: "2026-12-01T09:00:00.000Z",
        myRole: "MEMBER",
      },
    ]);
  });

  // The contract gives no tie-break; the service pins it to ascending id for a stable order.
  it("orders teams created at the same instant by ascending id", async () => {
    const caller = await createUser("Robin Vale");
    const ids = [1, 2, 3, 4, 5].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
    for (const i of [2, 0, 4, 1, 3]) {
      await seedTeam({
        id: ids[i]!,
        name: `Team ${i}`,
        createdAt: "2026-12-01T09:00:00.000Z",
        createdBy: caller.id,
        members: [{ userId: caller.id, role: "OWNER" }],
      });
    }

    const listed = (await listTeams(caller.id)).map((team) => team.id);

    expect(listed).toEqual(ids);
  });

  it("ignores a memberId query parameter", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");
    const mine = await seedTeam({
      name: "Mine",
      createdAt: "2026-12-01T09:00:00.000Z",
      createdBy: caller.id,
      members: [{ userId: caller.id, role: "OWNER" }],
    });
    await seedTeam({
      name: "Theirs",
      createdAt: "2026-12-02T09:00:00.000Z",
      createdBy: other.id,
      members: [{ userId: other.id, role: "OWNER" }],
    });

    const items = await listTeams(caller.id, `?memberId=${other.id}`);

    expect(items.map((team) => team.id)).toEqual([mine.id]);
  });

  it("shows a team created through the API to its creator only", async () => {
    const caller = await createUser("Robin Vale");
    const other = await createUser("Sam Okafor");

    const res = await postTeam(caller.id, { name: "Night Shift" });
    expect(res.status, res.text).toBe(201);

    expect(await listTeams(caller.id)).toEqual([TeamResponse.parse(res.body)]);
    expect(await listTeams(other.id)).toEqual([]);
  });

  it.each([
    ["no x-user-id", "/teams", undefined],
    ["an empty x-user-id", "/teams", ""],
    ["only a memberId query", "/teams?memberId=00000000-0000-4000-8000-000000000001", undefined],
  ])("answers 401 with %s", async (_case, path, header) => {
    const req = request(app).get(path);
    if (header !== undefined) req.set("x-user-id", header);

    expectError(await req, 401, "UNAUTHENTICATED");
  });
});
