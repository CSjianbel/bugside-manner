import { createPrisma, type PrismaClient } from "../../src/db.js";

/**
 * A real Prisma client on the throwaway test database. `vitest.config.ts` sets
 * DATABASE_URL, applies migrations once (global setup) and runs test files one
 * at a time, because they all share this database.
 *
 * Usage:
 *   const prisma = createTestPrisma();
 *   beforeEach(() => resetDb(prisma));
 *   afterAll(() => prisma.$disconnect());
 */
export function createTestPrisma(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set; run the tests through Vitest");
  return createPrisma(url);
}

/** Empties every users_db table, children before parents so foreign keys hold. */
export async function resetDb(prisma: PrismaClient): Promise<void> {
  await prisma.teamMember.deleteMany();
  await prisma.team.deleteMany();
  await prisma.user.deleteMany();
}
