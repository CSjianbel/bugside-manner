"use client";

import type { ApiTaskResponse, ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { useCallback, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import type { SaveOutcome } from "./use-tasks";

/** A handoff just made, still to be played on the sheet and then on the ticket. */
export interface Handoff {
  taskId: string;
  userId: string;
  /** Tells one handoff from the next, so each plays once. */
  key: number;
}

/** What an open sheet says about its task's assignment. */
export interface AssignOutcome {
  said?: string;
  failure?: string;
}

interface Options {
  send: (taskId: string, assigneeId: string | null) => Promise<SaveOutcome>;
  /** Is this task's sheet open to hear how it went? */
  isOpen: (taskId: string) => boolean;
  report: (key: string, message: string) => void;
  clearNotice: (key: string) => void;
  /** For the board's status region, when there is no sheet. */
  announce: (text: string) => void;
  /** The server says the chosen person has left the team. */
  onNotMember: () => void;
}

function failureText(error: unknown, title: string, person: ApiTeamMemberResponse | null) {
  if (error instanceof ApiError && error.status === 404) {
    return `“${title}” is no longer there. It may have been removed, or you're no longer in its team.`;
  }
  const what = person
    ? `Couldn't assign “${title}” to ${person.name}.`
    : `Couldn't unassign “${title}”.`;
  if (error instanceof ApiError && error.code === "ASSIGNEE_NOT_MEMBER") {
    return `${what} They're not a member of this team any more. Pick someone else.`;
  }
  if (error instanceof ApiError && error.status >= 400 && error.status <= 500) {
    return `${what} ${describeError(error)}`;
  }
  return `${what} We couldn't reach the server. Try again in a moment.`;
}

/** Assigning: what gets said, where, and whether there's an arrival to show. */
export function useAssign({ send, isOpen, report, clearNotice, announce, onNotMember }: Options) {
  const [outcomes, setOutcomes] = useState<Record<string, AssignOutcome>>({});
  const [handoff, setHandoff] = useState<Handoff>();
  const count = useRef(0);
  /** The newest assignment of each task. */
  const latest = useRef(new Map<string, number>());

  const tell = useCallback(
    (taskId: string, outcome: AssignOutcome) =>
      setOutcomes((all) => ({ ...all, [taskId]: outcome })),
    [],
  );

  /** `person` null unassigns. */
  function assign(task: ApiTaskResponse, person: ApiTeamMemberResponse | null) {
    const userId = person?.userId ?? null;
    if (userId === task.assigneeId) return;
    const key = ++count.current;
    const notice = `${task.id}:assignee`;
    latest.current.set(task.id, key);
    setHandoff(userId ? { taskId: task.id, userId, key } : undefined);
    clearNotice(notice);
    tell(task.id, {});
    send(task.id, userId).then(
      (result) => {
        // With a newer one queued, this is no longer news.
        if (result !== "saved" || latest.current.get(task.id) !== key) return;
        const text = person
          ? `Assigned ${task.title} to ${person.name}`
          : `Unassigned ${task.title}`;
        if (isOpen(task.id)) tell(task.id, { said: text });
        else announce(text);
      },
      (error: unknown) => {
        setHandoff((current) => (current?.key === key ? undefined : current));
        if (error instanceof ApiError && error.code === "ASSIGNEE_NOT_MEMBER") onNotMember();
        const failure = failureText(error, task.title, person);
        if (isOpen(task.id)) tell(task.id, { failure });
        else report(notice, failure);
      },
    );
  }

  return {
    assign,
    outcomes,
    /** Someone else handed this task over: show it arriving, as for one made here. */
    receive: useCallback(
      (taskId: string, userId: string) => setHandoff({ taskId, userId, key: ++count.current }),
      [],
    ),
    /** A closed sheet's messages are old news. */
    forget: useCallback((taskId: string) => tell(taskId, {}), [tell]),
    handoff,
    /** The arrival has been seen. */
    arrived: useCallback(
      (key?: number) =>
        setHandoff((current) => (key === undefined || current?.key === key ? undefined : current)),
      [],
    ),
  };
}
