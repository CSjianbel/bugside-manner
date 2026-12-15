import {
  HttpError,
  ServiceCallError,
  taskAssignedDedupeKey,
  type CreateNotificationBody,
  type Logger,
  type ServiceClient,
  type TeamMemberResponse,
} from "@task-manager/shared";
import type { PrismaClient } from "./db.js";
import type { Task } from "./generated/prisma/client.js";
import { findTaskForCaller } from "./task-access.js";

export type AssignDeps = {
  log: Logger;
  prisma: PrismaClient;
  users: ServiceClient;
  notify: ServiceClient;
};

/** The assignee must be in the task's team. A 404 from users is a 422 here, not a hidden 404. */
async function requireAssigneeInTeam(users: ServiceClient, teamId: string, assigneeId: string) {
  try {
    await users.get<TeamMemberResponse>(`/teams/${teamId}/members/${assigneeId}`);
  } catch (err) {
    if (err instanceof ServiceCallError && err.status === 404) {
      throw new HttpError(422, "ASSIGNEE_NOT_MEMBER", "Assignee is not a member of the team");
    }
    throw err;
  }
}

/**
 * Saves the new assignee only if it differs from what is stored, and reads the row
 * back in the same transaction. Of several concurrent identical assigns, exactly one
 * gets `changed: true`, so only that one sends a notification. The `updatedAt` read
 * back is the one the dedupe key uses.
 */
async function saveAssignee(prisma: PrismaClient, taskId: string, assigneeId: string | null) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.task.updateMany({
      where: {
        id: taskId,
        // NULL never matches `not: x` in SQL, so spell it out.
        ...(assigneeId === null
          ? { assigneeId: { not: null } }
          : { OR: [{ assigneeId: null }, { assigneeId: { not: assigneeId } }] }),
      },
      data: { assigneeId, updatedAt: new Date() },
    });
    const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
    return { task, changed: count > 0 };
  });
}

/** Runs the assign flow of docs/contracts.md §4. Returns the task to send back. */
export async function assignTask(
  { log, prisma, users, notify }: AssignDeps,
  taskId: string,
  callerId: string,
  assigneeId: string | null,
): Promise<Task> {
  const { task, member } = await findTaskForCaller({ prisma, users }, taskId, callerId);
  if (assigneeId === task.assigneeId) return task;

  if (assigneeId !== null) await requireAssigneeInTeam(users, task.teamId, assigneeId);

  const { task: saved, changed } = await saveAssignee(prisma, taskId, assigneeId);
  if (!changed) return saved; // a concurrent identical assign won; it sends the notification

  log.info({ taskId, teamId: saved.teamId, assigneeId }, "task assigned");

  if (assigneeId !== null && assigneeId !== callerId) {
    const body: CreateNotificationBody = {
      type: "TASK_ASSIGNED",
      userId: assigneeId,
      payload: {
        taskId,
        teamId: saved.teamId,
        taskTitle: saved.title,
        assignedById: callerId,
        assignedByName: member.name,
      },
      dedupeKey: taskAssignedDedupeKey(taskId, assigneeId, saved.updatedAt),
    };
    try {
      // This wait is bounded by the shared client's 5s timeout.
      await notify.post("/notifications", body);
    } catch (err) {
      // The assignment stays saved: no outbox, on purpose (contracts §4).
      log.error({ taskId, assigneeId, err }, "notify failed");
    }
  }
  return saved;
}
