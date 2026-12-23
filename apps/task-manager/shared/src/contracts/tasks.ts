/** Tasks service contracts (internal). The gateway exposes the same shapes under /api/tasks. */
import { z } from "zod";
import { DateOnly, Id, listOf, Timestamp } from "./common.js";

export const TaskStatus = z.enum(["TODO", "IN_PROGRESS", "DONE"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const TaskTitle = z.string().trim().min(1, "Enter a title").max(200);

/** Trimmed; an empty string is stored as `null`. */
export const TaskDescription = z
  .string()
  .trim()
  .max(10_000)
  .transform((s) => (s === "" ? null : s))
  .nullable();

export const TaskResponse = z.object({
  id: Id,
  teamId: Id,
  title: z.string(),
  description: z.string().nullable(),
  status: TaskStatus,
  creatorId: Id,
  assigneeId: Id.nullable(),
  dueDate: DateOnly.nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type TaskResponse = z.infer<typeof TaskResponse>;

/**
 * Ordered by `createdAt` ascending, then `id`. No pagination: over the service's
 * limit only the newest tasks are returned, and `truncated` is true.
 */
export const TaskListResponse = listOf(TaskResponse).extend({ truncated: z.boolean() });
export type TaskListResponse = z.infer<typeof TaskListResponse>;

/** `GET /tasks?teamId=&status=&assigneeId=`. `teamId` is required. */
export const ListTasksQuery = z.object({
  teamId: Id,
  status: TaskStatus.optional(),
  assigneeId: Id.optional(),
});
export type ListTasksQuery = z.infer<typeof ListTasksQuery>;

/** New tasks start as TODO and unassigned; assign with `POST /tasks/:id/assign`. */
export const CreateTaskBody = z.object({
  teamId: Id,
  title: TaskTitle,
  description: TaskDescription.optional(),
  dueDate: DateOnly.nullable().optional(),
});
export type CreateTaskBody = z.input<typeof CreateTaskBody>;
export type CreateTaskBodyParsed = z.output<typeof CreateTaskBody>;

/**
 * Partial update. At least one field. `null` clears `description` / `dueDate`.
 * `teamId`, `creatorId` and `assigneeId` cannot be changed here.
 */
export const UpdateTaskBody = z
  .strictObject({
    title: TaskTitle.optional(),
    description: TaskDescription.optional(),
    status: TaskStatus.optional(),
    dueDate: DateOnly.nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Change at least one field",
  });
export type UpdateTaskBody = z.input<typeof UpdateTaskBody>;
export type UpdateTaskBodyParsed = z.output<typeof UpdateTaskBody>;

/** `null` unassigns the task (no notification). */
export const AssignTaskBody = z.object({ assigneeId: Id.nullable() });
export type AssignTaskBody = z.infer<typeof AssignTaskBody>;

/**
 * The dedupe key for a TASK_ASSIGNED notification. `assignedAt` is the task's
 * `updatedAt` after the assignment was saved, so the key is the same for every
 * retry of one assignment and different for each new assignment.
 */
export function taskAssignedDedupeKey(
  taskId: string,
  assigneeId: string,
  assignedAt: Date | string,
) {
  const iso = typeof assignedAt === "string" ? assignedAt : assignedAt.toISOString();
  return `task-assigned:${taskId}:${assigneeId}:${iso}`;
}
