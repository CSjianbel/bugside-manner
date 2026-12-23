"use client";

import { CreateCaseBody, MAX_MESSAGE_LENGTH } from "@triage/server/contracts";
import { useRouter } from "next/navigation";
import { useRef, useState, type SubmitEvent } from "react";
import { describeError, openCase } from "@/lib/api";
import { Alert } from "./alert";
import { Button } from "./button";

type Field = "message" | "senderEmail";

export function TicketForm() {
  const router = useRouter();
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState<{ field: Field; error: string }>();
  const [failure, setFailure] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (pending) return;
    setFailure(undefined);
    setInvalid(undefined);

    const ticket = CreateCaseBody.safeParse({
      message: messageRef.current!.value,
      senderEmail: emailRef.current!.value.trim() || undefined,
    });
    if (!ticket.success) {
      const issue = ticket.error.issues[0]!;
      const field = issue.path[0] as Field;
      setInvalid({ field, error: issue.message });
      (field === "message" ? messageRef : emailRef).current!.focus();
      return;
    }

    setPending(true);
    try {
      const { id } = await openCase(ticket.data);
      // Stays pending: the page is about to change.
      router.push(`/cases/${id}`);
    } catch (error) {
      setFailure(describeError(error));
      setPending(false);
    }
  }

  const errorFor = (field: Field) => (invalid?.field === field ? invalid.error : undefined);
  const fieldProps = (field: Field) => ({
    id: field,
    "aria-invalid": errorFor(field) !== undefined,
    "aria-describedby": `${field}-note`,
  });

  return (
    <form onSubmit={onSubmit} noValidate className="tag">
      <div className="flex flex-1 flex-col gap-5 px-(--tag-inset) pb-6">
        {failure && <Alert>{failure}</Alert>}
        <div className="flex flex-1 flex-col gap-2">
          <label htmlFor="message" className="font-bold">
            Client&apos;s message
          </label>
          <textarea
            ref={messageRef}
            {...fieldProps("message")}
            rows={6}
            // Pasting is the first thing to do here.
            autoFocus
            className="field flex-1 resize-none py-3 font-client text-client"
          />
          <Note field="message" error={errorFor("message")}>
            {`Paste it exactly as they wrote it, up to ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} characters.`}
          </Note>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="senderEmail" className="font-bold">
            Sender&apos;s email (optional)
          </label>
          <input
            ref={emailRef}
            {...fieldProps("senderEmail")}
            type="email"
            autoComplete="off"
            className="field h-11 shrink-0"
          />
          <Note field="senderEmail" error={errorFor("senderEmail")}>
            Helps find their records sooner.
          </Note>
        </div>
      </div>
      <Button type="submit" strip pending={pending}>
        {pending ? "Starting investigation" : "Investigate"}
      </Button>
    </form>
  );
}

/** The hint under a field, replaced by what's wrong with it. */
function Note({ field, error, children }: { field: Field; error?: string; children: string }) {
  return (
    <p
      id={`${field}-note`}
      className={error ? "text-small font-semibold text-stop" : "text-small text-ink-soft"}
    >
      {error ?? children}
    </p>
  );
}
