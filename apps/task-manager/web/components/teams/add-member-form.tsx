"use client";

import { ApiAddMemberBody, ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { apiFetch } from "@/lib/api/client";
import { SuccessNote } from "./success-note";
import { useInlineForm } from "./use-inline-form";

function checkEmail(value: string) {
  if (!value.trim()) return { ok: false, message: "Enter an email address." } as const;
  const body = ApiAddMemberBody.safeParse({ email: value });
  if (!body.success) {
    return { ok: false, message: "Enter a valid email address, like name@example.test." } as const;
  }
  return { ok: true, body: body.data } as const;
}

interface AddMemberFormProps {
  teamId: string;
  onAdded: (member: ApiTeamMemberResponse) => void;
}

/** Whether the caller may see this is up to the parent; the gateway still enforces it. */
export function AddMemberForm({ teamId, onAdded }: AddMemberFormProps) {
  const [added, setAdded] = useState<ApiTeamMemberResponse>();
  const { formRef, value, onChange, onSubmit, pending, fieldErrors, formError } = useInlineForm({
    field: "email",
    check: checkEmail,
    onStart: () => setAdded(undefined),
    send: (body) =>
      apiFetch(`/api/teams/${encodeURIComponent(teamId)}/members`, {
        method: "POST",
        body,
        schema: ApiTeamMemberResponse,
      }),
    onDone: (member) => {
      setAdded(member);
      onAdded(member);
    },
  });

  return (
    <>
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="off"
          hint="They need an account already."
          value={value}
          onChange={onChange}
          errors={fieldErrors}
        />
        <Button type="submit" pending={pending} className="self-start">
          {pending ? "Adding member" : "Add member"}
        </Button>
      </form>
      {/* The new row is added to the end of the list, often out of sight. */}
      <SuccessNote>{added && `Added ${added.name} to the team.`}</SuccessNote>
    </>
  );
}
