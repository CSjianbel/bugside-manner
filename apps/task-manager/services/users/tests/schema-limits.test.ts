// Column limits must hold everything the shared contracts accept (TeamName,
// UserName), including characters outside the Basic Multilingual Plane.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetDb } from "./helpers/db.js";

const prisma = createTestPrisma();
beforeEach(() => resetDb(prisma));
afterAll(() => prisma.$disconnect());

const createUser = (name = "Robin Example") =>
  prisma.user.create({
    data: { email: "robin@example.test", name, passwordHash: "not-a-real-hash" },
  });

describe("column limits", () => {
  it("accepts a 100 character team name", async () => {
    const user = await createUser();
    const name = "t".repeat(100);
    const team = await prisma.team.create({ data: { name, createdBy: user.id } });
    expect((await prisma.team.findUnique({ where: { id: team.id } }))?.name).toBe(name);
  });

  it("rejects, rather than truncates, a 101 character team name", async () => {
    const user = await createUser();
    await expect(
      prisma.team.create({ data: { name: "t".repeat(101), createdBy: user.id } }),
    ).rejects.toMatchObject({ code: "P2000" });
    expect(await prisma.team.count()).toBe(0);
  });

  it("stores 4-byte UTF-8 characters in user and team names unchanged", async () => {
    // 50 code points = 100 UTF-16 units, the most the contracts' max(100) allows of these.
    const name = "\u{1F332}".repeat(50);
    const user = await createUser(name);
    const team = await prisma.team.create({ data: { name, createdBy: user.id } });
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.name).toBe(name);
    expect((await prisma.team.findUnique({ where: { id: team.id } }))?.name).toBe(name);
  });
});
