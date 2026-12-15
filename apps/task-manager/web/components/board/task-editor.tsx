"use client";

import { TaskStatus, type ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Assignee } from "./assignee";
import { STATUS_LABEL, STATUSES } from "./status";
import { TitleField } from "./title-field";
import { MAX_LENGTH, useTaskDraft, type DraftOptions } from "./use-task-draft";

interface TaskEditorProps extends DraftOptions {
  members: ApiTeamMemberResponse[];
  meId: string;
}

const label = "font-display text-ui font-semibold";
const control = "w-full rounded-field border border-control bg-paper px-3 text-body text-ink";

/** Blurs on Enter, which is what saves. */
const saveOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
  if (event.key === "Enter") event.currentTarget.blur();
};

export function TaskEditor({ members, meId, ...options }: TaskEditorProps) {
  const { task } = options;
  const draft = useTaskDraft(options);

  return (
    <div className="flex flex-col gap-5">
      {draft.failure && (
        <Alert
          action={
            <Button
              variant="quiet"
              onClick={(event) => {
                // This button goes away with the alert; keep focus in the sheet.
                event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
                draft.retry();
              }}
            >
              Try again
            </Button>
          }
        >
          {draft.failure}
        </Alert>
      )}
      <TitleField
        maxLength={MAX_LENGTH.title}
        value={draft.value("title")}
        errors={draft.errors.title}
        onChange={(value) => draft.change("title", value)}
        onBlur={() => draft.commit("title")}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="task-description" className={label}>
          Description
        </label>
        <textarea
          id="task-description"
          rows={5}
          maxLength={MAX_LENGTH.description}
          value={draft.value("description")}
          aria-invalid={draft.errors.description ? true : undefined}
          aria-describedby={draft.errors.description ? "task-description-error" : undefined}
          onChange={(event) => draft.change("description", event.target.value)}
          onBlur={() => draft.commit("description")}
          className={`${control} resize-y py-2 aria-invalid:border-2 aria-invalid:border-brick`}
        />
        {draft.errors.description && (
          <p id="task-description-error" className="text-meta font-medium text-brick">
            {draft.errors.description.join(". ")}
          </p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="task-status" className={label}>
            Status
          </label>
          <select
            id="task-status"
            value={task.status}
            onChange={(event) => draft.changeStatus(TaskStatus.parse(event.target.value))}
            className={`${control} h-11`}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="Due date"
          type="date"
          value={draft.value("dueDate")}
          errors={draft.errors.dueDate}
          onChange={(event) => draft.change("dueDate", event.target.value)}
          onBlur={() => draft.commit("dueDate")}
          onKeyDown={saveOnEnter}
        />
      </div>

      {/* Slice 4 puts the member picker here. */}
      <div className="flex flex-col gap-1.5">
        <p className={label}>Assignee</p>
        <Assignee assigneeId={task.assigneeId} members={members} meId={meId} />
      </div>

      <p role="status" className="min-h-5 text-meta text-graphite">
        {draft.note}
      </p>
    </div>
  );
}
