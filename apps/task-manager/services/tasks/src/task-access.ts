import type { ServiceClient, TeamMemberResponse } from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import type { Prisma, Task } from "./generated/prisma/client.js";
import { changesBetween, recordChange, type TaskChanges } from "./history.js";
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

/** Saves a new task together with its first history entry. */
export async function createTask(
  prisma: PrismaClient,
  data: Prisma.TaskUncheckedCreateInput,
): Promise<Task> {
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.create({ data });
    await recordChange(tx, {
      taskId: task.id,
      actorId: task.creatorId,
      action: "CREATED",
      changes: changesBetween(null, task),
    });
    return task;
  });
}

/** What can change about a task. An `undefined` field is left alone; `null` clears it. */
type TaskUpdate = Partial<
  Pick<
    Task,
    "title" | "description" | "status" | "dueDate" | "assigneeId" | "deletedAt" | "deletedById"
  >
>;

/**
 * Changes a task that `findTaskForCaller` has already let the caller at, and records the
 * change in the same transaction. The task may have been deleted since: then nothing is
 * written, and it is the same 404. If the task already has these values, nothing is
 * written either, and `changes` is empty.
 */
export async function changeTask(
  prisma: PrismaClient,
  { taskId, actorId, update }: { taskId: string; actorId: string; update: TaskUpdate },
): Promise<{ task: Task; changes: TaskChanges }> {
  return prisma.$transaction(async (tx) => {
    // Locks the row, so concurrent changes take turns and each one compares itself with
    // what the last one saved. Prisma has no call for this. It must come first: a plain
    // read before it would fix what the transaction sees to a moment before the wait.
    await tx.$queryRaw`SELECT id FROM Task WHERE id = ${taskId} FOR UPDATE`;
    const current = await tx.task.findUnique({ where: { id: taskId, deletedAt: null } });
    if (!current) throw notFound();

    const given = Object.fromEntries(
      Object.entries(update).filter(([, value]) => value !== undefined),
    ) as TaskUpdate;
    const changes = changesBetween(current, { ...current, ...given });
    if (Object.keys(changes).length === 0) return { task: current, changes };

    const isDelete = "deletedAt" in changes;
    const task = await tx.task.update({
      where: { id: taskId },
      // A delete leaves `updatedAt` alone: it keeps saying when the task was last edited.
      data: { ...given, updatedAt: isDelete ? current.updatedAt : new Date() },
    });
    await recordChange(tx, {
      taskId,
      actorId,
      action: isDelete ? "DELETED" : "UPDATED",
      changes,
    });
    return { task, changes };
  });
}
