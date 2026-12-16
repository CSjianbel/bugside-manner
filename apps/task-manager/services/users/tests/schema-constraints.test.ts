// What the database enforces and fills in (docs/plan.md section 3, users_db),
// exercised through the Prisma client the service will use.
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Allowance for clock rounding between the test and the stored value. */
const SKEW_MS = 1000;

const userData = (email: string, name = "Robin Example") => ({
  email,
  name,
  passwordHash: "not-a-real-hash",
});
const createUser = (email = "robin@example.test") => prisma.user.create({ data: userData(email) });
const createTeam = (createdBy: string, name = "Team Juniper") =>
  prisma.team.create({ data: { name, createdBy } });

function expectRecent(value: Date, since: number) {
  expect(value.getTime()).toBeGreaterThanOrEqual(since - SKEW_MS);
  expect(value.getTime()).toBeLessThanOrEqual(Date.now() + SKEW_MS);
}

describe("defaults", () => {
  it("fills in a User's id, createdAt and updatedAt", async () => {
    const since = Date.now();
    const user = await createUser();
    expect(user.id).toMatch(UUID);
    expectRecent(user.createdAt, since);
    expectRecent(user.updatedAt, since);
  });

  it("advances updatedAt, not createdAt, when a User changes", async () => {
    const before = await createUser();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const after = await prisma.user.update({
      where: { id: before.id },
      data: { name: "Robin Renamed" },
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(after.createdAt).toEqual(before.createdAt);
  });

  it("fills in a Team's id and createdAt", async () => {
    const user = await createUser();
    const since = Date.now();
    const team = await createTeam(user.id);
    expect(team.id).toMatch(UUID);
    expectRecent(team.createdAt, since);
  });

  it("fills in a TeamMember's joinedAt", async () => {
    const user = await createUser();
    const team = await createTeam(user.id);
    const since = Date.now();
    const member = await prisma.teamMember.create({
      data: { teamId: team.id, userId: user.id, role: "OWNER" },
    });
    expectRecent(member.joinedAt, since);
  });
});

describe("User", () => {
  it("rejects a second user with the same email", async () => {
    await createUser("sam@example.test");
    await expect(createUser("sam@example.test")).rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.user.count()).toBe(1);
  });

  it("accepts a 255 character email and a 100 character name", async () => {
    const email = `${"a".repeat(255 - "@example.test".length)}@example.test`;
    const user = await prisma.user.create({ data: userData(email, "é".repeat(100)) });
    expect(user.email).toBe(email);
    expect(user.name).toBe("é".repeat(100));
  });

  it("rejects, rather than truncates, a 101 character name", async () => {
    await expect(
      prisma.user.create({ data: userData("long@example.test", "n".repeat(101)) }),
    ).rejects.toMatchObject({ code: "P2000" });
    expect(await prisma.user.count()).toBe(0);
  });
});

describe("Team", () => {
  it("allows two teams with the same name", async () => {
    const user = await createUser();
    await createTeam(user.id);
    await createTeam(user.id);
    expect(await prisma.team.count()).toBe(2);
  });

  it("rejects a creator that is not a user", async () => {
    await expect(createTeam(randomUUID())).rejects.toMatchObject({ code: "P2003" });
    expect(await prisma.team.count()).toBe(0);
  });
});

describe("TeamMember", () => {
  async function seed() {
    const owner = await createUser("owner@example.test");
    const other = await createUser("other@example.test");
    const team = await createTeam(owner.id);
    await prisma.teamMember.create({ data: { teamId: team.id, userId: owner.id, role: "OWNER" } });
    return { owner, other, team };
  }

  it("rejects the same user twice in a team, even with a different role", async () => {
    const { owner, team } = await seed();
    await expect(
      prisma.teamMember.create({ data: { teamId: team.id, userId: owner.id, role: "MEMBER" } }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.teamMember.count()).toBe(1);
  });

  it("allows several users per team and several teams per user", async () => {
    const { owner, other, team } = await seed();
    const second = await createTeam(owner.id, "Team Alder");
    await prisma.teamMember.create({ data: { teamId: team.id, userId: other.id, role: "MEMBER" } });
    await prisma.teamMember.create({
      data: { teamId: second.id, userId: owner.id, role: "OWNER" },
    });
    expect(await prisma.teamMember.count()).toBe(3);
  });

  it("can be looked up by (teamId, userId)", async () => {
    const { owner, other, team } = await seed();
    const find = (userId: string) =>
      prisma.teamMember.findUnique({ where: { teamId_userId: { teamId: team.id, userId } } });
    expect(await find(owner.id)).toMatchObject({ role: "OWNER" });
    expect(await find(other.id)).toBeNull();
  });

  it("rejects an unknown team", async () => {
    const user = await createUser();
    await expect(
      prisma.teamMember.create({ data: { teamId: randomUUID(), userId: user.id, role: "MEMBER" } }),
    ).rejects.toMatchObject({ code: "P2003" });
    expect(await prisma.teamMember.count()).toBe(0);
  });

  it("rejects an unknown user", async () => {
    const { team } = await seed();
    await expect(
      prisma.teamMember.create({ data: { teamId: team.id, userId: randomUUID(), role: "MEMBER" } }),
    ).rejects.toMatchObject({ code: "P2003" });
    expect(await prisma.teamMember.count()).toBe(1);
  });

  // Raw SQL, so it is the database and not the Prisma client that rejects the value.
  it("only stores OWNER or MEMBER as a role", async () => {
    const { other, team } = await seed();
    const insert = (role: string) => prisma.$executeRaw`
      INSERT INTO TeamMember (teamId, userId, role, joinedAt)
      VALUES (${team.id}, ${other.id}, ${role}, NOW())`;

    await expect(insert("ADMIN")).rejects.toThrow();
    expect(await prisma.teamMember.count()).toBe(1);
    // The same statement with a valid role works, so the role was the problem.
    await expect(insert("MEMBER")).resolves.toBe(1);
  });
});
