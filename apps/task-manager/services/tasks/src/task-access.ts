import type { ServiceClient, TeamMemberResponse } from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import type { Task } from "./generated/prisma/client.js";
import { notFound, requireMember } from "./membership.js";

/**
 * Loads a task for a caller who is in the task's team, along with the caller's
 * membership. An unknown task and a task of someone else's team are the same 404.
 * Both IDs must be validated UUIDs (see `requireMember`).
 */
export async function findTaskForCaller(
  { prisma, users }: { prisma: PrismaClient; users: ServiceClient },
  taskId: string,
  callerId: string,
): Promise<{ task: Task; member: TeamMemberResponse }> {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw notFound();
  const member = await requireMember(users, task.teamId, callerId);
  return { task, member };
}
