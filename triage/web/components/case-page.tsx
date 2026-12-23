"use client";

import type { CaseView, Report, Step } from "@triage/server/contracts";
import { clsx } from "clsx";
import { useCase } from "@/lib/use-case";
import { Alert } from "./alert";
import { Button } from "./button";

export function CasePage({ id }: { id: string }) {
  const { view, problem, reload, connected, retry } = useCase(id);

  if (problem) {
    return (
      <Alert action={problem.canTryAgain && <Button onClick={reload}>Try again</Button>}>
        {problem.message}
      </Alert>
    );
  }
  if (!view) return <p className="text-ink-soft">Loading the case</p>;

  return (
    <div className="grid items-start gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <ClientMessage ticket={view.ticket} />
      <div className="flex min-w-0 flex-col gap-8">
        <StatusLine view={view} connected={connected} />
        {view.status === "failed" && (
          <Alert
            action={
              <Button pending={retry.pending} onClick={() => void retry.start()}>
                Retry
              </Button>
            }
          >
            <p>{view.error}</p>
            {retry.error && <p className="mt-1">Retry didn&apos;t start. {retry.error}</p>}
          </Alert>
        )}
        {view.report && <ReportSection report={view.report} />}
        <Steps steps={view.steps} running={view.status === "running"} />
      </div>
    </div>
  );
}

/** Set in its own typeface: these are the client's words, everything else is the tool's. */
function ClientMessage({ ticket }: { ticket: CaseView["ticket"] }) {
  return (
    <section
      aria-labelledby="message-title"
      className="rounded-md bg-sheet p-6 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"
    >
      <h2 id="message-title" className="text-small text-ink-soft">
        Message from {ticket.senderEmail ? <SenderEmail email={ticket.senderEmail} /> : "a client"}
      </h2>
      <p className="mt-4 font-client text-client break-words whitespace-pre-wrap">
        {ticket.message}
      </p>
    </section>
  );
}

const SenderEmail = ({ email }: { email: string }) => (
  <span className="font-semibold break-all text-ink">{email}</span>
);

const TONE = { running: "bg-working", done: "bg-ready", failed: "bg-stop" };

function StatusLine({ view, connected }: { view: CaseView; connected: boolean }) {
  return (
    <p role="status" className="flex items-center gap-3 text-title font-semibold">
      <span
        aria-hidden="true"
        className={clsx("size-3.5 shrink-0 rounded-full", TONE[view.status])}
      />
      {describeStatus(view, connected)}
    </p>
  );
}

function describeStatus({ status, startedAt, finishedAt }: CaseView, connected: boolean) {
  if (status === "running") return connected ? "Investigating" : "Connection lost. Reconnecting";
  const took = finishedAt ? ` after ${duration(startedAt, finishedAt)}` : "";
  return status === "done" ? `Report ready${took}` : `Investigation failed${took}`;
}

function duration(from: string, to: string): string {
  const seconds = Math.round((Date.parse(to) - Date.parse(from)) / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

function ReportSection({ report }: { report: Report }) {
  return (
    <section aria-labelledby="report-title" className="flex max-w-[68ch] flex-col gap-6">
      <div>
        <h2 id="report-title" className="font-semibold">
          Report
        </h2>
        <p className="mt-2 text-lead break-words">{report.summary}</p>
      </div>
      <div>
        <h3 className="font-semibold">Cause</h3>
        <p className="mt-1 break-words">{report.cause}</p>
      </div>
      {report.nextSteps.length > 0 && (
        <div>
          <h3 className="font-semibold">Next steps</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {report.nextSteps.map((text, i) => (
              <li key={i} className="break-words">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Steps({ steps, running }: { steps: Step[]; running: boolean }) {
  return (
    <section aria-labelledby="steps-title">
      <h2 id="steps-title" className="font-semibold">
        Steps
      </h2>
      <ol
        aria-labelledby="steps-title"
        aria-live="polite"
        className={clsx("trail mt-3", running && "trail-running")}
      >
        {steps.map(({ text }, i) => (
          <li key={i} className="break-words">
            {text}
          </li>
        ))}
      </ol>
    </section>
  );
}
