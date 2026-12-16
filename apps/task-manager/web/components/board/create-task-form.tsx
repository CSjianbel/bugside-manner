"use client";

import { ApiCreateTaskBody, type ApiTaskResponse } from "@task-manager/shared/contracts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { useInlineForm } from "@/components/teams/use-inline-form";
import { createTask } from "@/lib/api/tasks";

interface CreateTaskFormProps {
  teamId: string;
  onStart: () => void;
  onCreated: (task: ApiTaskResponse) => void;
}

export function CreateTaskForm({ teamId, onStart, onCreated }: CreateTaskFormProps) {
  const { formRef, value, onChange, onSubmit, pending, fieldErrors, formError } = useInlineForm({
    field: "title",
    check: (title) => {
      if (!title.trim()) return { ok: false, message: "Enter a title." };
      const body = ApiCreateTaskBody.safeParse({ teamId, title });
      if (!body.success) return { ok: false, message: "Use 200 characters or fewer." };
      return { ok: true, body: body.data };
    },
    onStart,
    send: createTask,
    onDone: onCreated,
  });

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-2 px-1">
      {formError && <Alert>Couldn&apos;t add the task. {formError}</Alert>}
      <TextField
        label="New task"
        name="title"
        autoComplete="off"
        value={value}
        onChange={onChange}
        errors={fieldErrors}
      />
      <Button type="submit" pending={pending} className="self-start">
        {pending ? "Adding task" : "Add task"}
      </Button>
    </form>
  );
}
