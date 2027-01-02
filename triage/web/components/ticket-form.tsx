"use client";

import { CreateCaseBody } from "@triage/server/contracts";
import { useRouter } from "next/navigation";
import { useRef, useState, ViewTransition, type SubmitEvent } from "react";
import { describeError, openCase } from "@/lib/api";
import { handOver } from "@/lib/use-case";
import { Alert } from "./alert";
import { Button } from "./button";
import { EmptyTrace } from "./trace";

type Field = "message" | "senderEmail";

export function TicketForm() {
  const router = useRouter();
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState<{ field: Field; error: string }>();
  const [failure, setFailure] = useState<string>();
  const [pending, setPending] = useState(false);
  const [hasMessage, setHasMessage] = useState(false);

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
      const opened = await openCase(ticket.data);
      handOver(opened);
      // Stays pending: the page is about to change.
      router.push(`/cases/${opened.id}`);
    } catch (error) {
      setFailure(describeError(error));
      setPending(false);
    }
  }

  const errorFor = (field: Field) => (invalid?.field === field ? invalid.error : undefined);
  const fieldProps = (field: Field) => ({
    id: field,
    "aria-invalid": errorFor(field) !== undefined,
    "aria-describedby": errorFor(field) && `${field}-error`,
  });

  return (
    <>
      <form onSubmit={onSubmit} noValidate>
        {failure && (
          <div className="mb-5">
            <Alert>{failure}</Alert>
          </div>
        )}
        <ViewTransition name="message" share="morph message" default="none">
          <div className="composer">
            <label htmlFor="message" className="sr-only">
              Client&apos;s message
            </label>
            <textarea
              ref={messageRef}
              {...fieldProps("message")}
              placeholder="Paste their message exactly as they wrote it"
              onChange={(event) => setHasMessage(event.target.value.trim() !== "")}
              // Pasting is the first thing to do here.
              autoFocus
              className="block h-44 w-full resize-none px-6 py-5 text-lg outline-none"
            />
            <FieldError field="message" error={errorFor("message")} />
            <div className="flex flex-wrap items-center gap-3 border-t border-line py-3 pr-3 pl-6">
              <label htmlFor="senderEmail" className="font-semibold">
                From<span className="sr-only"> (sender&apos;s email, optional)</span>
              </label>
              <input
                ref={emailRef}
                {...fieldProps("senderEmail")}
                type="email"
                placeholder="Sender's email, if you have it"
                autoComplete="off"
                className="h-11 min-w-0 flex-1 basis-1/2 rounded-lg px-2"
              />
              <Button type="submit" pending={pending} className="max-sm:w-full">
                {pending ? "Starting investigation" : "Investigate"}
              </Button>
            </div>
            <FieldError field="senderEmail" error={errorFor("senderEmail")} />
          </div>
        </ViewTransition>
      </form>
      <p className="mt-4 mb-[5vh] text-mist">
        Nothing is changed in the app, and nothing is sent to the client.
      </p>
      <EmptyTrace ready={hasMessage} />
    </>
  );
}

/** What is wrong with a field, right under it. */
const FieldError = ({ field, error }: { field: Field; error?: string }) =>
  error && (
    <p id={`${field}-error`} className="px-6 pb-4 font-semibold text-stop">
      {error}
    </p>
  );
