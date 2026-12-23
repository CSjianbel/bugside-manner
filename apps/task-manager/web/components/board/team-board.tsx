"use client";

import { Id, type ApiTaskResponse, type TaskStatus } from "@task-manager/shared/contracts";
import { LoaderCircle } from "lucide-react";
import { AnimatePresence, LayoutGroup } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "@/components/shell/me-context";
import { TeamNav } from "@/components/teams/team-nav";
import { TeamNotFound } from "@/components/teams/team-not-found";
import { useTeamName } from "@/components/teams/use-team-name";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ApiError, isNotFound } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { loadMembers, loadTask } from "@/lib/api/tasks";
import { usePageTitle } from "@/lib/hooks/use-page-title";
import { useResource } from "@/lib/hooks/use-resource";
import { onTaskChanged } from "@/lib/session/task-events";
import { BoardColumn } from "./board-column";
import { CreateTaskForm } from "./create-task-form";
import { STATUS_LABEL, STATUSES } from "./status";
import { TaskEditor } from "./task-editor";
import { MissingTask, TaskNotFound, TaskSheet } from "./task-sheet";
import { TaskTicket } from "./task-ticket";
import { useAssign } from "./use-assign";
import { useCardFocus } from "./use-card-focus";
import { useDeleteTask } from "./use-delete-task";
import { useNotices } from "./use-notices";
import { FIELD_NAMES, type DraftOptions, type Drafts, type LostSave } from "./use-task-draft";
import { useTaskUrl } from "./use-task-url";
import { useTasks } from "./use-tasks";

export function TeamBoard({ teamId }: { teamId: string }) {
  const me = useMe();
  const name = useTeamName(teamId);
  usePageTitle(name);
  const { notices, report, clearNotice, clearTaskNotices, clearNotices } = useNotices();
  const taskId = useSearchParams().get("task");

  /** The list and the open task as they are now, for effects and replies that come later. */
  const listed = useRef<ApiTaskResponse[]>(undefined);
  const showing = useRef(taskId);

  /** A change was refused because its task has been deleted. */
  const onGone = useCallback(
    (id: string) => {
      clearTaskNotices(id);
      const title = listed.current?.find((task) => task.id === id)?.title;
      // Its own sheet says so itself.
      if (!title || showing.current === id) return;
      report(
        `${id}:gone`,
        `“${title}” is no longer there. It may have been deleted, or you're no longer in its team.`,
      );
    },
    [clearTaskNotices, report],
  );

  const list = useTasks(teamId, onGone);
  const { tasks, gone, adopt, refresh, drop, save } = list;
  useEffect(() => {
    listed.current = tasks;
    showing.current = taskId;
  });
  const members = useResource(useCallback(() => loadMembers(teamId), [teamId]));
  const url = useTaskUrl(taskId);
  const focus = useCardFocus();

  const [mineOnly, setMineOnly] = useState(false);
  /** What just happened, for the status region. `shown` if it needs to be seen too. */
  const [note, setNote] = useState<{ text: string; shown?: boolean }>();
  /** Text that couldn't be saved after its sheet closed, kept for next time. */
  const unsaved = useRef(new Map<string, Drafts>());

  /** The open sheet, by task, which hears about failures itself. */
  const editors = useRef(new Map<string, (lost: LostSave) => void>());

  const assignment = useAssign({
    send: list.assign,
    isOpen: (id) => editors.current.has(id),
    report,
    clearNotice,
    announce: (text) => setNote({ text }),
    // In place: `reload` would swap the board, and any open sheet, for a spinner.
    onNotMember: () =>
      void loadMembers(teamId).then(
        (fresh) => members.update(() => fresh),
        () => {}, // The old list stays; the failure is already being reported.
      ),
  });
  const { forget, arrived, handoff, receive } = assignment;

  /** Just deleted here, and still shown by its sheet until that has closed. */
  const [leaving, setLeaving] = useState<ApiTaskResponse>();
  if (leaving && leaving.id !== taskId) setLeaving(undefined);

  /** The server no longer has this task, whoever deleted it. */
  const removeTask = useCallback(
    (id: string) => {
      drop(id);
      clearTaskNotices(id);
    },
    [drop, clearTaskNotices],
  );

  const deletion = useDeleteTask({
    isOpen: (id) => editors.current.has(id),
    report,
    clearNotice,
    onDeleted: (task) => {
      removeTask(task.id);
      setNote({ text: `Deleted ${task.title}` });
      // Not `isOpen`: a refused edit may already have replaced the editor.
      if (showing.current !== task.id) return;
      setLeaving(task);
      url.close();
    },
    onMissing: (task) => {
      removeTask(task.id);
      setNote({ text: `${task.title} was already gone` });
    },
  });
  const { forget: forgetDeletion } = deletion;

  /** Fetches a listed task again. One we don't have is `MissingTask`'s to fetch. */
  const recheck = useCallback(
    (id: string) => {
      if (!listed.current?.some((task) => task.id === id)) return;
      loadTask(id).then(refresh, (error: unknown) => {
        if (isNotFound(error)) removeTask(id);
        // Otherwise the copy we have stays.
      });
    },
    [refresh, removeTask],
  );

  // The board's copy may be old by the time a task is opened.
  useEffect(() => {
    if (taskId) recheck(taskId);
  }, [taskId, recheck]);

  /**
   * A notification named a task, listed here or not. It only counts as arriving
   * if it has become mine since the board last showed it.
   */
  const deliver = useCallback(
    (id: string) => {
      // Still loading: the list being fetched will have it.
      if (!listed.current) return;
      loadTask(id).then(
        (task) => {
          if (task.teamId !== teamId) return;
          const before = listed.current?.find((item) => item.id === id);
          // An older copy than ours says nothing new.
          if (before && Date.parse(task.updatedAt) < Date.parse(before.updatedAt)) return;
          if (before) refresh(task);
          else adopt(task);
          if (task.assigneeId === me.id && before?.assigneeId !== me.id) receive(id, me.id);
        },
        (error: unknown) => {
          if (isNotFound(error)) removeTask(id);
          // Otherwise the copy we have, if any, stays.
        },
      );
    },
    [teamId, me.id, adopt, refresh, receive, removeTask],
  );

  useEffect(() => onTaskChanged(deliver), [deliver]);

  const attach = useCallback<DraftOptions["attach"]>(
    (taskId, receive) => {
      editors.current.set(taskId, receive);
      unsaved.current.delete(taskId);
      return () => {
        editors.current.delete(taskId);
        forget(taskId);
        forgetDeletion(taskId);
      };
    },
    [forget, forgetDeletion],
  );

  /** Every save goes through here: a newer value replaces whatever was lost before. */
  const saveField = useCallback<DraftOptions["save"]>(
    (taskId, field, patch) => {
      const kept = unsaved.current.get(taskId);
      if (kept && field !== "status") delete kept[field];
      clearNotice(`${taskId}:${field}`);
      return save(taskId, field, patch);
    },
    [save, clearNotice],
  );

  const onLostSave = useCallback(
    (lost: LostSave) => {
      const { task, field, typed, reason } = lost;
      if (gone.has(task.id)) return;
      const receive = editors.current.get(task.id);
      if (receive) return receive(lost);
      if (field !== "status" && typed !== undefined) {
        unsaved.current.set(task.id, { ...unsaved.current.get(task.id), [field]: typed });
      }
      report(
        `${task.id}:${field}`,
        field === "status"
          ? `Couldn't change the status of “${task.title}”. ${reason}`
          : typed === undefined
            ? `Your change to the ${FIELD_NAMES[field]} of “${task.title}” wasn't saved. ${reason}`
            : `Couldn't save the ${FIELD_NAMES[field]} of “${task.title}”. Open the task to try again.`,
      );
    },
    [report, gone],
  );

  function move(task: ApiTaskResponse, status: TaskStatus) {
    if (task.status === status) return;
    setNote(undefined);
    // Its drop has been seen; in another column it mustn't play again.
    arrived();
    saveField(task.id, "status", { status }).then(
      (outcome) => {
        if (outcome === "saved") {
          setNote({ text: `Moved ${task.title} to ${STATUS_LABEL[status]}` });
        }
      },
      (error: unknown) =>
        report(
          `${task.id}:status`,
          `Couldn't move “${task.title}” to ${STATUS_LABEL[status]}. ${describeError(error)}`,
        ),
    );
  }

  const errors = [list.error, members.status === "error" ? members.error : undefined].filter(
    Boolean,
  );
  if (
    errors.some(
      (error) => error instanceof ApiError && (error.status === 404 || error.status === 400),
    )
  ) {
    return <TeamNotFound />;
  }

  const people = members.status === "ready" ? members.data.items : [];
  const ready = tasks && members.status === "ready";
  const shown = ready ? tasks.filter((task) => !mineOnly || task.assigneeId === me.id) : [];
  const open = ready ? (tasks.find((task) => task.id === taskId) ?? leaving) : undefined;

  return (
    <div {...focus}>
      <TeamNav teamId={teamId} current="board" />

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <h1
          id="board-title"
          tabIndex={-1}
          className="min-h-10.5 min-w-0 font-display text-page break-words"
        >
          {/* Unseen while the name is on its way, so the stand-in never flashes by. */}
          {name === undefined ? (
            <span className="sr-only">Team board</span>
          ) : (
            (name ?? "Team board")
          )}
        </h1>
        {ready && (
          <button
            type="button"
            aria-pressed={mineOnly}
            onClick={() => {
              setMineOnly(!mineOnly);
              setNote(undefined);
              // A ticket the filter brings back later isn't arriving any more.
              arrived();
            }}
            className="group inline-flex h-11 items-center gap-2 rounded-full border border-control bg-paper pr-5 pl-2 font-display text-ui font-semibold transition-colors duration-150 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
          >
            <Avatar
              name={me.name}
              size="sm"
              className="group-aria-pressed:ring-1 group-aria-pressed:ring-paper"
            />
            Assigned to me
          </button>
        )}
      </div>

      {notices.length > 0 && (
        <Alert
          className="mt-6"
          action={
            <Button variant="quiet" onClick={clearNotices}>
              Dismiss
            </Button>
          }
        >
          {notices.join(" ")}
        </Alert>
      )}
      {ready && (
        <p role="status" className={note?.shown ? "mt-4 text-meta text-graphite" : "sr-only"}>
          {note?.text}
        </p>
      )}

      {errors.length > 0 ? (
        <Alert
          className="mt-6 max-w-xl"
          action={
            <Button
              variant="quiet"
              onClick={() => {
                list.reload();
                members.reload();
              }}
            >
              Try again
            </Button>
          }
        >
          We couldn&apos;t load the board. {describeError(errors[0])}
        </Alert>
      ) : !ready ? (
        <p role="status" className="mt-8 flex items-center gap-2.5 text-graphite">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          Loading the board
        </p>
      ) : (
        <LayoutGroup>
          {list.truncated && (
            <p className="mt-4 text-meta text-graphite">
              This board shows the team&apos;s newest tasks. Some older ones aren&apos;t shown.
            </p>
          )}
          <div className="mt-6 grid items-start gap-4 md:grid-cols-3">
            {STATUSES.map((status) => {
              const column = shown.filter((task) => task.status === status);
              // New tickets arrive on top of To do. The API lists oldest first.
              if (status === "TODO") column.reverse();
              return (
                <BoardColumn
                  key={status}
                  status={status}
                  count={column.length}
                  emptyText={
                    mineOnly
                      ? "Nothing assigned to you here."
                      : status === "TODO"
                        ? "Add a task above."
                        : status === "IN_PROGRESS"
                          ? "Move a ticket here when work starts."
                          : "Finished tickets land here."
                  }
                  header={
                    status === "TODO" && (
                      <CreateTaskForm
                        teamId={teamId}
                        onStart={() => setNote(undefined)}
                        onCreated={(task) => {
                          adopt(task);
                          setNote(
                            mineOnly
                              ? {
                                  text: `Added ${task.title}. It isn't assigned to you, so this filter hides it.`,
                                  shown: true,
                                }
                              : { text: `Added ${task.title}` },
                          );
                        }}
                      />
                    )
                  }
                  onDropTask={(id, to) => {
                    const task = tasks.find((item) => item.id === id);
                    if (task) move(task, to);
                  }}
                >
                  {column.map((task) => (
                    <TaskTicket
                      key={task.id}
                      task={task}
                      members={people}
                      meId={me.id}
                      arrival={
                        handoff?.taskId === task.id &&
                        handoff.userId === task.assigneeId &&
                        taskId !== task.id
                          ? { key: handoff.key, drop: true, onDone: () => arrived(handoff.key) }
                          : undefined
                      }
                      onOpen={url.open}
                      onMove={move}
                    />
                  ))}
                </BoardColumn>
              );
            })}
          </div>
        </LayoutGroup>
      )}

      <AnimatePresence>
        {ready && taskId && (
          <TaskSheet
            key={taskId}
            taskId={taskId}
            label={open?.title ?? "Task details"}
            from={url.from}
            onClose={url.close}
          >
            {open ? (
              <TaskEditor
                task={open}
                members={people}
                meId={me.id}
                save={saveField}
                initial={unsaved.current.get(open.id) ?? {}}
                attach={attach}
                onLostSave={onLostSave}
                assignment={assignment.outcomes[open.id] ?? {}}
                handoff={handoff?.taskId === open.id ? handoff : undefined}
                onAssign={(person) => assignment.assign(open, person)}
                deletion={deletion.deletions[open.id] ?? {}}
                onDelete={() => deletion.remove(open)}
                onDeclineDelete={() => forgetDeletion(open.id)}
              />
            ) : Id.safeParse(taskId).success && !gone.has(taskId) ? (
              <MissingTask taskId={taskId} teamId={teamId} onFound={adopt} />
            ) : (
              // Deleted, or not an id at all: there is nothing to ask the server for.
              <TaskNotFound />
            )}
          </TaskSheet>
        )}
      </AnimatePresence>
    </div>
  );
}
