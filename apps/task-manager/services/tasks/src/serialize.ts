import type { TaskResponse } from "@task-manager/shared";
import type { Task } from "./generated/prisma/client.js";

/** The one place a database row becomes the API shape. */
export function toTaskResponse(task: Task): TaskResponse {
  return {
    id: task.id,
    teamId: task.teamId,
    title: task.title,
    description: task.description,
    status: task.status,
    creatorId: task.creatorId,
    assigneeId: task.assigneeId,
    // A DATE column, read back as UTC midnight.
    dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}
