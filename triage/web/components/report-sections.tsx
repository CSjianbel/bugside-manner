"use client";

import type { Report } from "@triage/server/contracts";
import { clsx } from "clsx";
import { CHECK, referenceOf } from "@/lib/report-words";
import { useCopy } from "@/lib/use-copy";
import { Button } from "./button";
import { Expandable } from "./expandable";
import { Row } from "./row";

/** Returns the parts side by side, not in one element, so each can appear in turn. */
export const ReportSections = ({ report }: { report: Report }) => (
  <>
    <div className="pb-8">
      <h2 className="sr-only">Report</h2>
      <p className="text-summary font-semibold text-pretty break-words font-stretch-106%">
        {report.summary}
      </p>
      {report.confidenceLowered && (
        <p className="mt-3.5 font-semibold text-stop">
          The agent called this confirmed, but cites no evidence that could be found. Treat it as
          likely at most.
        </p>
      )}
    </div>
    {report.nextSteps.length > 0 && (
      <Row title="Next steps">
        <ol className="space-y-2">
          {report.nextSteps.map((text, i) => (
            <li key={i} className="flex gap-3">
              <span
                aria-hidden="true"
                className="grid size-6.5 shrink-0 place-items-center rounded-lg bg-tint text-sm font-semibold"
              >
                {i + 1}
              </span>
              <span className="min-w-0">{text}</span>
            </li>
          ))}
        </ol>
      </Row>
    )}
    {report.impact && (
      <Row title="Impact">
        <p>{report.impact}</p>
      </Row>
    )}
    <Expandable title="Cause" open>
      <p className="pb-5">{report.cause}</p>
    </Expandable>
    {report.evidence.length > 0 && <EvidenceList evidence={report.evidence} />}
    {report.ruledOut && report.ruledOut.length > 0 && (
      <Expandable title="Ruled out" note={<Count>{report.ruledOut.length}</Count>}>
        <ul className="space-y-3.5 pb-5">
          {report.ruledOut.map(({ explanation, reason }, i) => (
            <li key={i}>
              <p className="font-semibold">{explanation}</p>
              <p>{reason}</p>
            </li>
          ))}
        </ul>
      </Expandable>
    )}
    {report.codeFix && (
      <Expandable title="Suggested code change">
        <p>{report.codeFix.description}</p>
        {/* Focusable, so long lines can be scrolled from the keyboard. */}
        <pre
          tabIndex={0}
          className="mt-3 mb-5 overflow-x-auto rounded-xl bg-paper px-4 py-3 font-mono text-small"
        >
          {report.codeFix.snippet}
        </pre>
      </Expandable>
    )}
    {report.draftReply && (
      <DraftReply text={report.draftReply} tooSure={report.confidenceLowered} />
    )}
  </>
);

const Count = ({ children }: { children: number }) => (
  <span className="text-small text-ink-soft">{children}</span>
);

function EvidenceList({ evidence }: Pick<Report, "evidence">) {
  const missing = evidence.filter(({ found }) => found === false).length;
  return (
    <Expandable
      title="Evidence"
      note={
        missing > 0 ? (
          <span className="text-small font-semibold text-stop">
            {missing} of {evidence.length} not found
          </span>
        ) : (
          <Count>{evidence.length}</Count>
        )
      }
    >
      <ul aria-label="Evidence" className="space-y-3.5 pb-5">
        {evidence.map((item, i) => (
          <li key={i}>
            <p>{item.finding}</p>
            <CopyText {...referenceOf(item)} />
            {item.found !== undefined && <Check {...CHECK[item.kind]} isFound={item.found} />}
          </li>
        ))}
      </ul>
    </Expandable>
  );
}

interface CheckProps {
  isFound: boolean;
  found: string;
  missing: string;
}

/** Whether the server could look it up, in words and with an icon, so not only by color. */
const Check = ({ isFound, found, missing }: CheckProps) => (
  <p
    className={clsx(
      "flex items-center gap-1.5 text-small",
      isFound ? "text-ink-soft" : "font-semibold text-stop",
    )}
  >
    <svg aria-hidden="true" viewBox="0 0 14 14" className="w-3">
      <path
        d={isFound ? "M2 7.5l3.5 3.5L12 3.5" : "M3 3l8 8M11 3l-8 8"}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    <span>{isFound ? found : missing}</span>
  </p>
);

/** Something to paste elsewhere, such as a place in the code. Pressing it copies it. */
function CopyText({ text, label = `Copy ${text}` }: { text: string; label?: string }) {
  const { copy, result } = useCopy(text);
  return (
    <p className="text-small">
      <button
        type="button"
        aria-label={label}
        title="Copy"
        onClick={copy}
        className="cursor-pointer border-b border-dashed border-control py-0.5 text-left font-mono break-all whitespace-pre-wrap text-ink-soft transition-colors hover:border-action hover:text-action"
      >
        {text}
      </button>
      <span aria-live="polite" className="ml-3 font-semibold">
        {result}
      </span>
    </p>
  );
}

interface DraftReplyProps {
  text: string;
  /** It was written for a cause that the server then found no evidence for. */
  tooSure?: boolean;
}

function DraftReply({ text, tooSure }: DraftReplyProps) {
  const { copy, result } = useCopy(text);
  return (
    <Expandable title="Draft reply">
      <p className="rounded-xl bg-paper px-4 py-3 whitespace-pre-wrap">{text}</p>
      {tooSure && (
        <p className="mt-3 font-semibold text-stop">
          This was written as if the cause were confirmed. Tone it down before you send it.
        </p>
      )}
      <div className="mt-3 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button onClick={copy}>Copy reply</Button>
        <span aria-live="polite" className="text-small font-semibold">
          {result}
        </span>
        <span className="text-small text-ink-soft">Check it first. Nothing is sent from here.</span>
      </div>
    </Expandable>
  );
}
