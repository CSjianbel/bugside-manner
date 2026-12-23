import type { ServiceClient, TeamMemberResponse } from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import type { Prisma, Task } from "./generated/prisma/client.js";
import { notFound, requireMember } from "./membership.js";

/**
 * Loads a task for a caller who is in the task's team, along with the caller's
 * membership. An unknown task, a deleted one and one of someone else's team are the
 * same 404.
 * Both IDs must be validated UUIDs (see `requireMember`).
 */
export async function findTaskForCaller(
  { prisma, users }: { prisma: PrismaClient; users: ServiceClient },
  taskId: string,
  callerId: string,
): Promise<{ task: Task; member: TeamMemberResponse }> {
  const task = await prisma.task.findUnique({ where: { id: taskId, deletedAt: null } });
  if (!task) throw notFound();
  const member = await requireMember(users, task.teamId, callerId);
  return { task, member };
}

/**
 * Changes a task that `findTaskForCaller` has already let the caller at, and reads it
 * back in the same transaction. The task may have been deleted since: then nothing is
 * written, and it is the same 404. `when` narrows what is changed; `changed` says
 * whether it applied.
 */
export async function updateLiveTask(
  prisma: PrismaClient,
  taskId: string,
  data: Prisma.TaskUncheckedUpdateManyInput,
  when: Prisma.TaskWhereInput = {},
): Promise<{ task: Task; changed: boolean }> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.task.updateMany({
      where: { AND: [{ id: taskId, deletedAt: null }, when] },
      data,
    });
    const task = await tx.task.findUnique({ where: { id: taskId, deletedAt: null } });
    if (!task) throw notFound();
    return { task, changed: count > 0 };
  });
}
