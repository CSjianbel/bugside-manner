import { getContext } from "@task-manager/shared";
import type { Prisma, Task, TaskAction } from "./generated/prisma/client.js";

type Value = string | null;

/** The fields that differ, each with its old and new value. */
export type TaskChanges = Partial<
  Record<keyof ReturnType<typeof recorded>, { from: Value; to: Value }>
>;

/**
 * Text as MySQL saves it. Half of a surrogate pair (a cut emoji) becomes U+FFFD in a text
 * column, but a JSON column refuses it, which would fail the whole change.
 */
const asStored = (text: string) => text.replace(/\p{Surrogate}/gu, "\uFFFD");

/**
 * What the history keeps of a task, as JSON values. The return type names every other
 * column, so a new one can't be left out by accident.
 */
function recorded(
  task: Task,
): Record<Exclude<keyof Task, "id" | "createdAt" | "updatedAt">, Value> {
  return {
    teamId: task.teamId,
    title: asStored(task.title),
    description: task.description && asStored(task.description),
    status: task.status,
    creatorId: task.creatorId,
    assigneeId: task.assigneeId,
    dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null,
    deletedAt: task.deletedAt?.toISOString() ?? null,
    deletedById: task.deletedById,
  };
}

/** Compares two states of a task. A new task has no `before`, so it starts from nulls. */
export function changesBetween(before: Task | null, after: Task): TaskChanges {
  const old = before && recorded(before);
  const changes: TaskChanges = {};
  for (const [name, to] of Object.entries(recorded(after))) {
    const field = name as keyof TaskChanges;
    const from = old?.[field] ?? null;
    if (from !== to) changes[field] = { from, to };
  }
  return changes;
}

/** Adds one entry. `tx` must be the transaction that makes the change itself. */
export async function recordChange(
  tx: Prisma.TransactionClient,
  entry: { taskId: string; actorId: string; action: TaskAction; changes: TaskChanges },
): Promise<void> {
  // `requestContext` gives every request an ID before any route runs.
  await tx.taskHistory.create({ data: { ...entry, requestId: getContext()!.requestId } });
}
