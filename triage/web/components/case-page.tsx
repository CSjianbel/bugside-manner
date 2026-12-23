"use client";

import type { CaseView, Report, Step } from "@triage/server/contracts";
import { clsx } from "clsx";
import { useEffect, useState } from "react";
import { useCase } from "@/lib/use-case";
import { Alert } from "./alert";
import { Button } from "./button";
import { Row } from "./row";
import { Split } from "./split";

export function CasePage({ id }: { id: string }) {
  const { view, problem, reload, connected, retry } = useCase(id);

  const problemAlert = problem && (
    <Alert action={problem.canTryAgain && <Button onClick={reload}>Try again</Button>}>
      {problem.message}
    </Alert>
  );
  if (!view) {
    return (
      <Split title={problem ? "This case can't be shown" : "Loading the case"} newCase>
        {problemAlert}
      </Split>
    );
  }

  return (
    <Split
      title="What the client said"
      newCase
      panel={<MessageTag view={view} link={problem ? "lost" : connected ? "live" : "retrying"} />}
    >
      <div className="mb-10 flex flex-col gap-6">
        {problemAlert}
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
        {view.status === "running" && (
          <p className="text-lead font-semibold text-ink-soft">The report will appear here.</p>
        )}
        {view.report && (
          <div>
            <h2 className="sr-only">Report</h2>
            <p className="text-lead font-semibold break-words">{view.report.summary}</p>
          </div>
        )}
      </div>
      {view.report && <ReportDetails report={view.report} />}
      <Steps view={view} />
    </Split>
  );
}

/** Whether live updates are arriving: yes, not until the browser reconnects, or not at all. */
type LiveLink = "live" | "retrying" | "lost";

/** The message has its own typeface: these are the client's words, the rest is the tool's. */
function MessageTag({ view, link }: { view: CaseView; link: LiveLink }) {
  const { message, senderEmail } = view.ticket;
  return (
    <section aria-labelledby="message-title" className="tag">
      <h2 id="message-title" className="px-(--tag-inset) text-small text-ink-soft">
        Message from{" "}
        {senderEmail ? (
          <span className="font-bold break-all text-ink">{senderEmail}</span>
        ) : (
          "a client"
        )}
      </h2>
      {/* On a desktop it fills the tag, whose height comes from the window, not the message. */}
      <div className="relative mt-2 flex-1 lg:min-h-48">
        {/* Focusable, so a long message can be scrolled from the keyboard. */}
        <div
          role="group"
          aria-labelledby="message-title"
          tabIndex={0}
          className="scroll-cue max-h-[45dvh] overflow-y-auto px-(--tag-inset) pt-1 pb-6 -outline-offset-4 lg:absolute lg:inset-0 lg:max-h-none"
        >
          <p className="font-client text-client break-words whitespace-pre-wrap">{message}</p>
        </div>
      </div>
      <StatusStrip view={view} link={link} />
    </section>
  );
}

const STRIP_COLOR = {
  running: "bg-working",
  done: "bg-ready",
  failed: "bg-stop text-paper",
};

function StatusStrip({ view, link }: { view: CaseView; link: LiveLink }) {
  const { status, startedAt } = view;
  return (
    <div className={clsx("strip", STRIP_COLOR[status])}>
      <p role="status">{describeStatus(view, link)}</p>
      {status === "running" && link === "live" && <Elapsed since={startedAt} />}
    </div>
  );
}

function describeStatus({ status, startedAt, finishedAt }: CaseView, link: LiveLink) {
  if (status === "running") {
    if (link === "lost") return "Connection lost";
    return link === "live" ? "Investigating" : "Connection lost. Reconnecting";
  }
  const took = finishedAt ? ` after ${duration(startedAt, finishedAt)}` : "";
  return status === "done" ? `Report ready${took}` : `Investigation failed${took}`;
}

/** Outside the status text, or a screen reader would announce every second. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{duration(since, now)}</span>;
}

function duration(from: string, to: string | number): string {
  const ms = new Date(to).getTime() - Date.parse(from);
  const seconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

function ReportDetails({ report }: { report: Report }) {
  return (
    <>
      <Row title="Cause">
        <p>{report.cause}</p>
      </Row>
      {report.evidence.length > 0 && (
        <Row title="Evidence">
          <ul className="space-y-3">
            {report.evidence.map(({ file, line, finding }, i) => (
              <li key={i}>
                <p>{finding}</p>
                <p className="font-mono text-small break-all text-ink-soft">{`${file}:${line}`}</p>
              </li>
            ))}
          </ul>
        </Row>
      )}
      {report.nextSteps.length > 0 && (
        <Row title="Next steps">
          <ul className="list-disc space-y-1.5 pl-5">
            {report.nextSteps.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        </Row>
      )}
    </>
  );
}

function Steps({ view: { steps, startedAt, status } }: { view: CaseView }) {
  return (
    <Row title="Steps">
      <ol
        aria-label="Steps"
        aria-live="polite"
        className={clsx("trail", status === "running" && "trail-running")}
      >
        {steps.map((step, i) => (
          <StepItem key={i} step={step} startedAt={startedAt} />
        ))}
      </ol>
    </Row>
  );
}

const StepItem = ({ step, startedAt }: { step: Step; startedAt: string }) => (
  <li>
    <div className="flex items-baseline justify-between gap-6">
      <span className="min-w-0">{step.text}</span>{" "}
      <span className="shrink-0 text-small text-ink-soft tabular-nums">
        {duration(startedAt, step.at)}
      </span>
    </div>
  </li>
);
