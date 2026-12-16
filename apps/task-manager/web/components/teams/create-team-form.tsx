"use client";

import { ApiCreateTeamBody, ApiTeamResponse } from "@task-manager/shared/contracts";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { apiFetch } from "@/lib/api/client";
import { SuccessNote } from "./success-note";
import { useInlineForm } from "./use-inline-form";

function checkName(value: string) {
  if (!value.trim()) return { ok: false, message: "Enter a team name." } as const;
  const body = ApiCreateTeamBody.safeParse({ name: value });
  if (!body.success) return { ok: false, message: "Use 100 characters or fewer." } as const;
  return { ok: true, body: body.data } as const;
}

export function CreateTeamForm({ onCreated }: { onCreated: (team: ApiTeamResponse) => void }) {
  const [created, setCreated] = useState<ApiTeamResponse>();
  const { formRef, value, onChange, onSubmit, pending, fieldErrors, formError } = useInlineForm({
    field: "name",
    check: checkName,
    onStart: () => setCreated(undefined),
    send: (body) => apiFetch("/api/teams", { method: "POST", body, schema: ApiTeamResponse }),
    onDone: (team) => {
      setCreated(team);
      onCreated(team);
    },
  });

  return (
    <>
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <TextField
          label="Team name"
          name="name"
          autoComplete="off"
          value={value}
          onChange={onChange}
          errors={fieldErrors}
        />
        <Button type="submit" pending={pending} className="self-start">
          {pending ? "Creating team" : "Create team"}
        </Button>
      </form>
      {/* The new team is added above the fold on small screens, so say so here. */}
      <SuccessNote>
        {created && (
          <>
            Created &ldquo;{created.name}&rdquo;.{" "}
            <Link href={`/teams/${created.id}`} className="link">
              Open it
            </Link>
          </>
        )}
      </SuccessNote>
    </>
  );
}
