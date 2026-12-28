import type { Logger, ServiceClient } from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import { changeTask, findTaskForCaller } from "./task-access.js";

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

  await changeTask(prisma, {
    taskId,
    actorId: callerId,
    update: { deletedAt: new Date(), deletedById: callerId },
  });

  log.info({ taskId, teamId: task.teamId }, "task deleted");
}
