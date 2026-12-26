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
import { changeTask, findTaskForCaller } from "./task-access.js";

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

  const { task: saved, changes } = await changeTask(prisma, {
    taskId,
    actorId: callerId,
    update: { assigneeId },
  });
  // A concurrent identical assign won. Only that one sends a notification.
  if (!changes.assigneeId) return saved;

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
