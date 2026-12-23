import type { Logger, ServiceClient } from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import { notFound } from "./membership.js";
import { findTaskForCaller } from "./task-access.js";

/**
 * Soft delete: the row stays, with who deleted it and when, so support can trace
 * it and put it back. The app itself has no way to restore one.
 */
export async function deleteTask(
  { log, prisma, users }: { log: Logger; prisma: PrismaClient; users: ServiceClient },
  taskId: string,
  callerId: string,
): Promise<void> {
  const { task } = await findTaskForCaller({ prisma, users }, taskId, callerId);

  // Raw SQL because Prisma's update would also move `updatedAt`, which must keep
  // saying when the task was last edited. The condition lets only the first of two
  // concurrent deletes through, so the second can't replace the name on the first.
  const count = await prisma.$executeRaw`
    UPDATE Task SET deletedAt = ${new Date()}, deletedById = ${callerId}
    WHERE id = ${taskId} AND deletedAt IS NULL`;
  if (count === 0) throw notFound();

  log.info({ taskId, teamId: task.teamId }, "task deleted");
}
