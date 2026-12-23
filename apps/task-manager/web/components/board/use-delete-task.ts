"use client";

import type { ApiTaskResponse } from "@task-manager/shared/contracts";
import { useCallback, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { deleteTask } from "@/lib/api/tasks";

/** Where a task's deletion stands. Kept by task, as its sheet can be closed meanwhile. */
export interface Deletion {
  pending?: boolean;
  failure?: string;
}

interface Options {
  /** Is this task's sheet open to hear how it went? */
  isOpen: (taskId: string) => boolean;
  report: (key: string, message: string) => void;
  clearNotice: (key: string) => void;
  onDeleted: (task: ApiTaskResponse) => void;
  /** Someone else got there first, or we're no longer in its team. */
  onMissing: (task: ApiTaskResponse) => void;
}

/**
 * Deleting isn't optimistic, unlike an edit: there is no undo, so the board only
 * says a task is gone once it is.
 */
export function useDeleteTask({ isOpen, report, clearNotice, onDeleted, onMissing }: Options) {
  const [deletions, setDeletions] = useState<Record<string, Deletion>>({});

  const tell = useCallback(
    (taskId: string, deletion: Deletion) => setDeletions((all) => ({ ...all, [taskId]: deletion })),
    [],
  );

  function remove(task: ApiTaskResponse) {
    const notice = `${task.id}:delete`;
    clearNotice(notice);
    tell(task.id, { pending: true });
    deleteTask(task.id).then(
      () => onDeleted(task),
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return onMissing(task);
        const reason = describeError(error);
        if (isOpen(task.id)) {
          tell(task.id, { failure: `Couldn't delete this task. ${reason}` });
        } else {
          tell(task.id, {});
          report(notice, `Couldn't delete “${task.title}”. ${reason}`);
        }
      },
    );
  }

  return {
    remove,
    deletions,
    /** A closed or declined question's failure is old news. One on its way isn't. */
    forget: useCallback(
      (taskId: string) =>
        setDeletions((all) => (all[taskId]?.failure ? { ...all, [taskId]: {} } : all)),
      [],
    ),
  };
}
