"use client";

import type { ApiTaskResponse, UpdateTaskBodyParsed } from "@task-manager/shared/contracts";
import { useCallback, useMemo, useRef, useState } from "react";
import { assignTask, loadTasks, updateTask } from "@/lib/api/tasks";
import { isNotFound } from "@/lib/api/client";
import { useResource } from "@/lib/hooks/use-resource";

export type TaskField = keyof UpdateTaskBodyParsed;
/**
 * "superseded": a newer save of the field will say how it went. "gone": the task
 * was deleted, so the change no longer matters.
 */
export type SaveOutcome = "saved" | "superseded" | "gone";

interface Change {
  taskId: string;
  patch: UpdateTaskBodyParsed | { assigneeId: string | null };
}

/** The API's order: `createdAt`, then `id`. */
const oldestFirst = (a: ApiTaskResponse, b: ApiTaskResponse) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id > b.id ? 1 : -1);

/**
 * Puts a task where the API would list it. One missing from a truncated list is
 * older than the rest, so adding it at the end would pass it off as the newest.
 */
function insertInOrder(items: ApiTaskResponse[], task: ApiTaskResponse) {
  const next = items.findIndex((item) => oldestFirst(item, task) > 0);
  return next === -1 ? [...items, task] : items.toSpliced(next, 0, task);
}

/**
 * The team's tasks, with optimistic edits. What the server has confirmed and
 * what is still on its way are kept apart: the board shows one laid over the
 * other, so a failed request is undone by forgetting it, and can't disturb a
 * newer change or another task. `onGone` hears of a task that turned out, when
 * changed, to have been deleted; it must be stable.
 */
export function useTasks(teamId: string, onGone: (taskId: string) => void) {
  const load = useCallback(() => loadTasks(teamId), [teamId]);
  const resource = useResource(load);
  const { update } = resource;
  const [changes, setChanges] = useState<Change[]>([]);
  /** The latest request for each task field, so requests for it go out in order. */
  const queues = useRef(new Map<string, Promise<unknown>>());
  /** How many saves of each task field have been started. */
  const versions = useRef(new Map<string, number>());

  /** Tasks the server no longer has. Kept, so a late reply can't bring one back. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  /** The same, for requests that settle before the next render. */
  const goneNow = useRef(new Set<string>());

  const confirmed = resource.status === "ready" ? resource.data.items : undefined;
  const tasks = useMemo(
    () =>
      confirmed
        ?.filter((task) => !gone.has(task.id))
        .map((task) =>
          changes
            .filter((change) => change.taskId === task.id)
            .reduce((shown, change) => ({ ...shown, ...change.patch }) as ApiTaskResponse, task),
        ),
    [confirmed, changes, gone],
  );

  /** Takes a deleted task off the board. Its edits are dropped without a word. */
  const drop = useCallback((taskId: string) => {
    goneNow.current.add(taskId);
    setGone(new Set(goneNow.current));
  }, []);

  /** Adds a task we learned of another way: just created, or opened by link. */
  const adopt = useCallback(
    (task: ApiTaskResponse) =>
      update((list) =>
        list.items.some((item) => item.id === task.id)
          ? list
          : { ...list, items: insertInOrder(list.items, task) },
      ),
    [update],
  );

  /**
   * Takes a fresh copy of a task already listed, unless ours is newer. An equal
   * `updatedAt` is taken too: a save moves it on but copies only its own field,
   * so the others can still be behind.
   */
  const refresh = useCallback(
    (task: ApiTaskResponse) =>
      update((list) => ({
        ...list,
        items: list.items.map((item) =>
          item.id === task.id &&
          task.teamId === teamId &&
          Date.parse(task.updatedAt) >= Date.parse(item.updatedAt)
            ? task
            : item,
        ),
      })),
    [update, teamId],
  );

  /**
   * Changes one field. A refused change is undone here, and then either
   * rejects or, if a newer save of the field has started since, resolves
   * "superseded": that one will say how it went. A change to a task that is
   * no longer there resolves "gone", and the task leaves the board.
   */
  const apply = useCallback(
    (
      taskId: string,
      field: TaskField | "assigneeId",
      patch: Change["patch"],
      call: () => Promise<ApiTaskResponse>,
    ): Promise<SaveOutcome> => {
      if (goneNow.current.has(taskId)) return Promise.resolve("gone");
      const change = { taskId, patch };
      const key = `${taskId}:${field}`;
      const version = (versions.current.get(key) ?? 0) + 1;
      versions.current.set(key, version);
      setChanges((all) => [...all, change]);
      const forget = () => setChanges((all) => all.filter((other) => other !== change));

      const send = async (): Promise<SaveOutcome> => {
        try {
          const saved = await call();
          // Only the field we sent: the rest of the reply may be older than the screen.
          update((list) => ({
            ...list,
            items: list.items.map((task) =>
              task.id === taskId
                ? { ...task, [field]: saved[field], updatedAt: saved.updatedAt }
                : task,
            ),
          }));
          return "saved";
        } catch (error) {
          if (goneNow.current.has(taskId)) return "gone";
          if (isNotFound(error)) {
            onGone(taskId);
            drop(taskId);
            return "gone";
          }
          if (versions.current.get(key) !== version) return "superseded";
          throw error;
        } finally {
          forget();
        }
      };

      const earlier = queues.current.get(key);
      const request = earlier ? earlier.then(send, send) : send();
      queues.current.set(key, request);
      const settled = () => {
        if (queues.current.get(key) === request) queues.current.delete(key);
      };
      request.then(settled, settled);
      return request;
    },
    [update, drop, onGone],
  );

  const save = useCallback(
    (taskId: string, field: TaskField, patch: UpdateTaskBodyParsed) =>
      apply(taskId, field, patch, () => updateTask(taskId, patch)),
    [apply],
  );

  /** Assigning has its own endpoint; it is never part of a PATCH. */
  const assign = useCallback(
    (taskId: string, assigneeId: string | null) =>
      apply(taskId, "assigneeId", { assigneeId }, () => assignTask(taskId, { assigneeId })),
    [apply],
  );

  return {
    status: resource.status,
    error: resource.status === "error" ? resource.error : undefined,
    reload: resource.reload,
    tasks,
    gone,
    drop,
    /** The team has older tasks that the list left out. */
    truncated: resource.status === "ready" && resource.data.truncated,
    adopt,
    refresh,
    save,
    assign,
  };
}
