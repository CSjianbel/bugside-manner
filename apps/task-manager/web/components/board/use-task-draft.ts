"use client";

import { ApiUpdateTaskBody, type ApiTaskResponse } from "@task-manager/shared/contracts";
import { useIsPresent } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import type { SaveOutcome, TaskField } from "./use-tasks";

export type TextFieldName = "title" | "description" | "dueDate";
export type Drafts = Partial<Record<TextFieldName, string>>;

export const FIELD_NAMES: Record<TaskField, string> = {
  title: "title",
  description: "description",
  dueDate: "due date",
  status: "status",
};

export const MAX_LENGTH = { title: 200, description: 10_000 };

/** A change that didn't stick, with no sheet left to say so. `typed` is kept for next time. */
export interface LostSave {
  task: ApiTaskResponse;
  field: TaskField;
  typed?: string;
  /** The status that was refused, to try again. */
  status?: ApiTaskResponse["status"];
  reason: string;
}

/** What an open sheet says when a save fails. */
const failureText = (field: TaskField, reason: string) =>
  field === "status"
    ? `Couldn't change the status. ${reason}`
    : `Couldn't save the ${FIELD_NAMES[field]}. Your edit is still here. ${reason}`;

export interface DraftOptions {
  task: ApiTaskResponse;
  save: (
    taskId: string,
    field: TaskField,
    patch: ReturnType<typeof ApiUpdateTaskBody.parse>,
  ) => Promise<SaveOutcome>;
  /** Edits that failed after the sheet closed, to bring back. */
  initial: Drafts;
  /**
   * Says this sheet is open: `initial` is now its own, and saves of this task
   * that fail elsewhere should be handed to `receive`. Returns the undo.
   */
  attach: (taskId: string, receive: (lost: LostSave) => void) => () => void;
  onLostSave: (lost: LostSave) => void;
}

/**
 * The sheet's edits. A field holds a draft only while it differs from the task,
 * so replies from the server never overwrite what is being typed.
 */
export function useTaskDraft({ task, save, initial, attach, onLostSave }: DraftOptions) {
  const [drafts, setDrafts] = useState<Drafts>(initial);
  const [errors, setErrors] = useState<Partial<Record<TaskField, string[]>>>({});
  const [failures, setFailures] = useState<Partial<Record<TaskField, string>>>({});
  const [inFlight, setInFlight] = useState(0);
  const [saved, setSaved] = useState(false);
  /** False once closing has begun, though the sheet may still be animating out. */
  const present = useIsPresent();

  // Refs too: a blur and a close can land before the next render.
  const draftsRef = useRef<Drafts>(initial);
  const sent = useRef(new Map<TaskField, unknown>());
  const mounted = useRef(true);
  const presentRef = useRef(true);
  const latest = useRef(task);
  const refusedStatus = useRef<ApiTaskResponse["status"]>(undefined);

  const setDraft = useCallback((field: TextFieldName, value: string | undefined) => {
    draftsRef.current = { ...draftsRef.current, [field]: value };
    setDrafts(draftsRef.current);
  }, []);

  const clearProblems = (field: TaskField) => {
    setFailures((all) => ({ ...all, [field]: undefined }));
    setErrors((all) => ({ ...all, [field]: undefined }));
  };

  function change(field: TextFieldName, value: string) {
    setDraft(field, value);
    setSaved(false);
    setErrors((all) => ({ ...all, [field]: undefined }));
  }

  async function send(field: TaskField, value: unknown, typed?: string) {
    const body = ApiUpdateTaskBody.parse({ [field]: value });
    const before = latest.current;
    sent.current.set(field, value);
    setInFlight((n) => n + 1);
    setSaved(false);
    clearProblems(field);
    try {
      if ((await save(before.id, field, body)) === "superseded") return;
      if (field !== "status" && draftsRef.current[field] === typed) setDraft(field, undefined);
      setSaved(true);
    } catch (error) {
      const status = field === "status" ? (value as ApiTaskResponse["status"]) : undefined;
      if (!mounted.current || !presentRef.current) {
        onLostSave({ task: before, field, typed, status, reason: describeError(error) });
        return;
      }
      if (status) refusedStatus.current = status;
      const own = error instanceof ApiError ? error.fieldErrors[field] : undefined;
      if (own?.length) setErrors((all) => ({ ...all, [field]: own }));
      else setFailures((all) => ({ ...all, [field]: failureText(field, describeError(error)) }));
    } finally {
      if (sent.current.get(field) === value) sent.current.delete(field);
      setInFlight((n) => n - 1);
    }
  }

  /** Saves a field if its draft really differs from the task. */
  function commit(field: TextFieldName, closing = false) {
    const typed = draftsRef.current[field];
    if (typed === undefined) return;
    const parsed = ApiUpdateTaskBody.safeParse({
      [field]: field === "dueDate" && typed === "" ? null : typed,
    });
    if (!parsed.success) {
      const emptied = field === "title" && !typed.trim();
      const message = emptied ? "Enter a title." : `Check the ${FIELD_NAMES[field]}.`;
      setErrors((all) => ({ ...all, [field]: [message] }));
      // An emptied title simply stays as it was. Anything else must not vanish quietly.
      if (closing && !emptied) onLostSave({ task: latest.current, field, reason: message });
      return;
    }
    const value = parsed.data[field];
    if (sent.current.has(field) && sent.current.get(field) === value) return;
    if (value === latest.current[field]) {
      setDraft(field, undefined);
      clearProblems(field);
    } else void send(field, value, typed);
  }

  const commitAll = (closing = false) => {
    commit("title", closing);
    commit("description", closing);
    commit("dueDate", closing);
  };
  const commitOnClose = useRef(commitAll);

  const changeStatus = (status: ApiTaskResponse["status"]) => void send("status", status);

  useEffect(() => {
    latest.current = task;
    commitOnClose.current = commitAll;
  });

  // Save as soon as closing starts (button, Escape, Back).
  useEffect(() => {
    presentRef.current = present;
    if (!present) commitOnClose.current(true);
  }, [present]);

  // A save from an earlier visit to this task can still fail while we're open.
  useEffect(() => {
    if (!present) return;
    return attach(latest.current.id, ({ field, typed, status, reason }) => {
      // Anything typed since is newer, and stays.
      if (field !== "status" && draftsRef.current[field] === undefined) setDraft(field, typed);
      if (status) refusedStatus.current = status;
      setSaved(false);
      setFailures((all) => ({ ...all, [field]: failureText(field, reason) }));
    });
  }, [present, attach, setDraft]);

  // And if the sheet is removed without closing first, e.g. on leaving the page.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Deferred, so React's development double-mount doesn't count as closing.
      queueMicrotask(() => {
        if (!mounted.current && presentRef.current) commitOnClose.current(true);
      });
    };
  }, []);

  const problems = Object.values(failures).filter(Boolean);

  return {
    value: (field: TextFieldName) => drafts[field] ?? task[field] ?? "",
    change,
    commit,
    changeStatus,
    retry() {
      commitAll();
      if (failures.status && refusedStatus.current) changeStatus(refusedStatus.current);
    },
    errors,
    failure: problems.join(" "),
    note: inFlight > 0 ? "Saving" : saved && problems.length === 0 ? "Saved" : "",
  };
}
