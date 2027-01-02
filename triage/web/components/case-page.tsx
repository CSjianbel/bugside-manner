"use client";

import type { CaseView } from "@triage/server/contracts";
import { clsx } from "clsx";
import { useState, ViewTransition } from "react";
import { reportFacts } from "@/lib/report-words";
import { duration, secondsBetween, useNow } from "@/lib/time";
import { canTrace, type StepRange } from "@/lib/trace-layout";
import { useCase } from "@/lib/use-case";
import { Alert } from "./alert";
import { Button } from "./button";
import { ReportSections } from "./report-sections";
import { Shell } from "./shell";
import { Steps } from "./steps";
import { Trace } from "./trace";

export function CasePage({ id }: { id: string }) {
  const { view, problem, reload, connected, retry } = useCase(id);
  /** The steps being pointed at, in the trace or in the list. */
  const [hot, setHot] = useState<StepRange>();

  const problemAlert = problem && (
    <Alert action={problem.canTryAgain && <Button onClick={reload}>Try again</Button>}>
      {problem.message}
    </Alert>
  );
  if (!view) {
    return (
      <Shell title={problem ? "This case can't be shown" : "Loading the case"} newCase>
        {problemAlert}
      </Shell>
    );
  }

  const link = problem ? "lost" : connected ? "live" : "retrying";
  return (
    <Shell
      title="Case"
      hideTitle
      newCase
      sheet={
        <div className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,1fr)_21.25rem]">
          <div className="min-w-0">
            {(problemAlert || view.status === "failed") && (
              <div className="mb-8 flex flex-col gap-4">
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
              </div>
            )}
            <div className={clsx(view.report && "reveal")}>
              {view.report && <ReportSections report={view.report} />}
              <Steps view={view} hot={hot} onPoint={setHot} />
            </div>
          </div>
          <Message view={view} />
        </div>
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-5 pt-2.5 pb-6.5">
        <div>
          <Status view={view} link={link} />
          <Clock view={view} ticking={link === "live"} />
        </div>
        <Facts view={view} />
      </div>
      {canTrace(view.steps) && (
        <Trace view={view} steps={view.steps} live={link === "live"} hot={hot} onPoint={setHot} />
      )}
    </Shell>
  );
}

/** Whether live updates are arriving: yes, not until the browser reconnects, or not at all. */
type LiveLink = "live" | "retrying" | "lost";

const STATUS_COLOR = {
  running: "bg-working text-ink",
  done: "bg-ready text-ink",
  failed: "bg-stop text-paper",
};

/** Each state has its own words and icon, so none depends on its color. */
function Status({ view, link }: { view: CaseView; link: LiveLink }) {
  const { status, startedAt, finishedAt } = view;
  const investigating = status === "running" && link === "live";
  return (
    <p
      role="status"
      className={clsx(
        "mb-3.5 inline-flex items-center gap-2 rounded-full py-0.5 pr-3.5 pl-2.5 font-semibold transition-colors duration-500",
        STATUS_COLOR[status],
      )}
    >
      {investigating ? (
        <span aria-hidden="true" className="beat size-2.25 rounded-full bg-current" />
      ) : (
        <svg aria-hidden="true" viewBox="0 0 14 14" className="w-3.25">
          <path
            d={ICON[status]}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span>
        {status === "running" ? RUNNING_TEXT[link] : ENDED_TEXT[status]}
        {finishedAt && (
          // The clock shows it too, but a screen reader is told only what is in here.
          <span className="sr-only"> after {duration(secondsBetween(startedAt, finishedAt))}</span>
        )}
      </span>
    </p>
  );
}

const ICON = {
  /** Two ends that don't meet: the connection is down. */
  running: "M1 7h4M9 7h4M5 4v6M9 4v6",
  done: "M2 7.5l3.5 3.5L12 3.5",
  failed: "M3 3l8 8M11 3l-8 8",
};
const RUNNING_TEXT = {
  live: "Investigating",
  retrying: "Connection lost. Reconnecting",
  lost: "Connection lost",
};
const ENDED_TEXT = { done: "Report ready", failed: "Investigation failed" };

/** Outside the status text, or a screen reader would announce every second. */
function Clock({ view, ticking }: { view: CaseView; ticking: boolean }) {
  const { status, startedAt, finishedAt, steps } = view;
  const running = status === "running";
  const now = useNow(1000, running && ticking);
  // A run that was cut short has no end, only a last step.
  const until = running ? now : (finishedAt ?? steps.at(-1)?.at);
  if (until === undefined) return null;
  return (
    <p
      aria-hidden={finishedAt !== undefined || undefined}
      className="text-clock font-semibold font-stretch-112%"
    >
      {duration(secondsBetween(startedAt, until))}
    </p>
  );
}

const STARTED_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function Facts({ view: { startedAt, steps, usage, report } }: { view: CaseView }) {
  const facts: [name: string, value: string | number][] = [
    ...(report ? reportFacts(report) : []),
    ["Started", STARTED_FORMAT.format(new Date(startedAt))],
    ["Steps", steps.length],
  ];
  if (usage) {
    // The Agent SDK's estimate, not a bill.
    const cost = usage.costUsd < 0.01 ? "under $0.01" : `$${usage.costUsd.toFixed(2)}`;
    facts.push(["Estimated cost", cost]);
  }
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-3.5 pb-1">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt className="text-small text-mist">{name}</dt>
          <dd className="text-lg font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Message({ view: { ticket } }: { view: CaseView }) {
  return (
    <ViewTransition name="message" share="morph message" default="none">
      {/* Focusable, so a long message can be scrolled from the keyboard. */}
      <section
        aria-labelledby="message-title"
        tabIndex={0}
        className="min-w-0 self-start rounded-2xl bg-paper px-6.5 py-6 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto"
      >
        <h2 id="message-title" className="font-semibold">
          Client&apos;s message
        </h2>
        {ticket.senderEmail && (
          <p className="text-small break-all text-ink-soft">{ticket.senderEmail}</p>
        )}
        <p className="mt-3.5 break-words whitespace-pre-wrap">{ticket.message}</p>
      </section>
    </ViewTransition>
  );
}
